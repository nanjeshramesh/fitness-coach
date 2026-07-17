import { HealthAggregate, MilestoneProgress, MilestoneRule } from '@fitness-coach/shared';

/**
 * Counts consecutive calendar days, walking backward from `today`, for
 * which an aggregate row exists and satisfies `predicate`. Stops at the
 * first missing day or the first day that fails the predicate.
 */
export function computeConsecutiveDayStreak(
  aggregatesByDate: Map<string, HealthAggregate>,
  predicate: (a: HealthAggregate) => boolean,
  today: Date,
): number {
  let streak = 0;
  const cursor = new Date(today);

  for (;;) {
    const dateKey = cursor.toISOString().slice(0, 10);
    const aggregate = aggregatesByDate.get(dateKey);
    if (!aggregate || !predicate(aggregate)) break;
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  return streak;
}

export function aggregatesToDateMap(aggregates: HealthAggregate[]): Map<string, HealthAggregate> {
  return new Map(aggregates.map((a) => [a.date, a]));
}

/**
 * Repeatable milestones (streaks, pain-free stretches) re-award every time
 * the metric climbs past the next multiple of the target — e.g. a 7-day
 * streak milestone fires again at day 14, day 21, etc. Non-repeatable
 * milestones are one-time badges: never re-evaluated once achieved.
 */
export function isAchievedNow(rule: MilestoneRule, metricValue: number, progress: MilestoneProgress | undefined): boolean {
  if (progress?.achieved && !rule.repeatable) return false;

  if (rule.repeatable) {
    const timesEarned = progress?.timesAchieved ?? 0;
    return metricValue >= rule.target * (timesEarned + 1);
  }

  return metricValue >= rule.target;
}
