import { GetCommand, QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { HealthAggregate, MilestoneMetric, UserProfile } from '@fitness-coach/shared';
import { ddbDocClient } from '../lib/clients';
import { requireEnv } from '../lib/env';
import { awardMilestone, getMilestoneProgress } from '../lib/milestones/awardKudos';
import { aggregatesToDateMap, computeConsecutiveDayStreak, isAchievedNow } from '../lib/milestones/evaluate';
import { MILESTONE_RULES } from '../lib/milestones/rules';

// Covers the longest streak rule (30 days) with margin.
const AGGREGATE_LOOKBACK_DAYS = 35;

async function computeMetricValue(userId: string, metric: MilestoneMetric, anchorDate: Date): Promise<number> {
  switch (metric) {
    case 'workout_days':
    case 'pain_free_days': {
      const since = new Date(anchorDate);
      since.setUTCDate(since.getUTCDate() - AGGREGATE_LOOKBACK_DAYS);
      const result = await ddbDocClient.send(
        new QueryCommand({
          TableName: requireEnv('HEALTH_AGGREGATES_TABLE_NAME'),
          KeyConditionExpression: 'userId = :userId AND #date >= :since',
          ExpressionAttributeNames: { '#date': 'date' },
          ExpressionAttributeValues: { ':userId': userId, ':since': since.toISOString().slice(0, 10) },
        }),
      );
      const byDate = aggregatesToDateMap((result.Items ?? []) as HealthAggregate[]);
      return metric === 'workout_days'
        ? computeConsecutiveDayStreak(byDate, (a) => (a.workoutMinutes ?? 0) > 0, anchorDate)
        : computeConsecutiveDayStreak(byDate, (a) => (a.painSelfReport ?? 0) <= 1, anchorDate);
    }

    case 'suggestions_completed': {
      const result = await ddbDocClient.send(
        new QueryCommand({
          TableName: requireEnv('FEEDBACK_EVENTS_TABLE_NAME'),
          KeyConditionExpression: 'userId = :userId',
          ExpressionAttributeValues: { ':userId': userId },
          Select: 'COUNT',
        }),
      );
      return result.Count ?? 0;
    }

    case 'kudos_earned': {
      const result = await ddbDocClient.send(
        new GetCommand({ TableName: requireEnv('KUDOS_LEDGER_TABLE_NAME'), Key: { userId, sk: 'TOTAL' } }),
      );
      return (result.Item?.kudosTotal as number | undefined) ?? 0;
    }
  }
}

async function evaluateUser(userId: string, anchorDate: Date): Promise<void> {
  for (const rule of MILESTONE_RULES) {
    const [metricValue, progress] = await Promise.all([
      computeMetricValue(userId, rule.metric, anchorDate),
      getMilestoneProgress(userId, rule.milestoneId),
    ]);

    if (isAchievedNow(rule, metricValue, progress)) {
      await awardMilestone(userId, rule, metricValue, progress?.timesAchieved ?? 0);
    }
  }
}

export async function handler(): Promise<void> {
  // Evaluate against the last full day, not "today" — the daily cron may
  // run before a user has synced today's data, which would otherwise read
  // as a broken streak.
  const anchorDate = new Date();
  anchorDate.setUTCHours(0, 0, 0, 0);
  anchorDate.setUTCDate(anchorDate.getUTCDate() - 1);

  const usersResult = await ddbDocClient.send(new ScanCommand({ TableName: requireEnv('USERS_TABLE_NAME') }));
  const users = (usersResult.Items ?? []) as UserProfile[];

  // Sequential per user — this runs once a day at solo/family scale, so
  // throughput isn't a concern, and it keeps memory/concurrency predictable
  // instead of fanning out every user's DynamoDB calls at once. Known
  // non-scaling shortcut; revisit (e.g. one invocation per user via
  // EventBridge + SQS fan-out) if this ever needs to handle many users.
  for (const user of users) {
    await evaluateUser(user.userId, anchorDate);
  }
}
