import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { PublishCommand } from '@aws-sdk/client-sns';
import { KudosAward, MilestoneProgress, MilestoneRule } from '@fitness-coach/shared';
import { ddbDocClient, snsClient } from '../clients';
import { requireEnv } from '../env';

export async function getMilestoneProgress(userId: string, milestoneId: string): Promise<MilestoneProgress | undefined> {
  const result = await ddbDocClient.send(
    new GetCommand({
      TableName: requireEnv('KUDOS_LEDGER_TABLE_NAME'),
      Key: { userId, sk: `MILESTONE#${milestoneId}` },
    }),
  );
  return result.Item as MilestoneProgress | undefined;
}

/**
 * Records a milestone achievement: bumps the running kudos total
 * atomically, logs an award event, updates progress state, and notifies
 * via SNS. Runs as several sequential writes rather than a transaction —
 * acceptable at solo/family scale where concurrent awards for the same
 * user don't happen (milestoneEvaluator runs once daily, single-threaded
 * per user).
 */
export async function awardMilestone(
  userId: string,
  rule: MilestoneRule,
  metricValue: number,
  priorTimesAchieved: number,
): Promise<void> {
  const tableName = requireEnv('KUDOS_LEDGER_TABLE_NAME');
  const now = new Date().toISOString();

  const totalUpdate = await ddbDocClient.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { userId, sk: 'TOTAL' },
      UpdateExpression: 'ADD kudosTotal :reward',
      ExpressionAttributeValues: { ':reward': rule.kudosReward },
      ReturnValues: 'UPDATED_NEW',
    }),
  );
  const newTotal = (totalUpdate.Attributes?.kudosTotal as number | undefined) ?? rule.kudosReward;

  const awardId = randomUUID();
  const award: KudosAward = {
    userId,
    timestamp: now,
    awardId,
    milestoneId: rule.milestoneId,
    title: rule.title,
    kudosReward: rule.kudosReward,
    newTotal,
  };

  const progress: MilestoneProgress = {
    userId,
    milestoneId: rule.milestoneId,
    progressCurrent: metricValue,
    progressTarget: rule.repeatable ? rule.target * (priorTimesAchieved + 1) : rule.target,
    achieved: true,
    achievedAt: now,
    timesAchieved: priorTimesAchieved + 1,
  };

  await Promise.all([
    ddbDocClient.send(new PutCommand({ TableName: tableName, Item: { ...award, sk: `AWARD#${now}#${awardId}` } })),
    ddbDocClient.send(new PutCommand({ TableName: tableName, Item: { ...progress, sk: `MILESTONE#${rule.milestoneId}` } })),
    snsClient.send(
      new PublishCommand({
        TopicArn: requireEnv('REWARD_NOTIFICATIONS_TOPIC_ARN'),
        Subject: `🎉 You earned ${rule.kudosReward} Kudos: ${rule.title}`,
        Message: JSON.stringify({
          userId,
          milestoneId: rule.milestoneId,
          title: rule.title,
          kudosReward: rule.kudosReward,
          newTotal,
          achievedAt: now,
        }),
      }),
    ),
  ]);
}
