import { HealthAggregate, MilestoneRule } from '@fitness-coach/shared';
import { aggregatesToDateMap, computeConsecutiveDayStreak, isAchievedNow } from './evaluate';

function aggregate(date: string, overrides: Partial<HealthAggregate> = {}): HealthAggregate {
  return { userId: 'u1', date, updatedAt: '2026-07-01T00:00:00.000Z', ...overrides };
}

const TODAY = new Date('2026-07-10T00:00:00.000Z');

describe('computeConsecutiveDayStreak', () => {
  it('counts consecutive workout days ending today', () => {
    const map = aggregatesToDateMap([
      aggregate('2026-07-10', { workoutMinutes: 30 }),
      aggregate('2026-07-09', { workoutMinutes: 20 }),
      aggregate('2026-07-08', { workoutMinutes: 45 }),
      aggregate('2026-07-07', { workoutMinutes: 0 }), // breaks the streak
    ]);

    const streak = computeConsecutiveDayStreak(map, (a) => (a.workoutMinutes ?? 0) > 0, TODAY);
    expect(streak).toBe(3);
  });

  it('returns 0 when today has no data', () => {
    const map = aggregatesToDateMap([aggregate('2026-07-09', { workoutMinutes: 30 })]);
    const streak = computeConsecutiveDayStreak(map, (a) => (a.workoutMinutes ?? 0) > 0, TODAY);
    expect(streak).toBe(0);
  });

  it('treats a missing day as breaking the streak', () => {
    const map = aggregatesToDateMap([
      aggregate('2026-07-10', { workoutMinutes: 30 }),
      // 2026-07-09 missing entirely
      aggregate('2026-07-08', { workoutMinutes: 30 }),
    ]);
    const streak = computeConsecutiveDayStreak(map, (a) => (a.workoutMinutes ?? 0) > 0, TODAY);
    expect(streak).toBe(1);
  });

  it('computes pain-free streaks', () => {
    const map = aggregatesToDateMap([
      aggregate('2026-07-10', { painSelfReport: 0 }),
      aggregate('2026-07-09', {}), // no report at all also counts as pain-free
      aggregate('2026-07-08', { painSelfReport: 3 }), // breaks it
    ]);
    const streak = computeConsecutiveDayStreak(map, (a) => (a.painSelfReport ?? 0) <= 1, TODAY);
    expect(streak).toBe(2);
  });
});

describe('isAchievedNow', () => {
  const streakRule: MilestoneRule = {
    milestoneId: 'streak-workout-7',
    title: '7-Day Streak',
    description: 'd',
    type: 'streak',
    metric: 'workout_days',
    target: 7,
    kudosReward: 20,
    repeatable: true,
  };

  const badgeRule: MilestoneRule = {
    milestoneId: 'cumulative-suggestions-10',
    title: 'Getting Started',
    description: 'd',
    type: 'cumulative',
    metric: 'suggestions_completed',
    target: 10,
    kudosReward: 15,
    repeatable: false,
  };

  it('is not achieved below target with no prior progress', () => {
    expect(isAchievedNow(streakRule, 5, undefined)).toBe(false);
  });

  it('is achieved at exactly the target with no prior progress', () => {
    expect(isAchievedNow(streakRule, 7, undefined)).toBe(true);
  });

  it('repeatable milestone requires reaching the next multiple after being earned once', () => {
    const progress = { userId: 'u1', milestoneId: 'streak-workout-7', progressCurrent: 7, progressTarget: 7, achieved: true, timesAchieved: 1 };
    expect(isAchievedNow(streakRule, 10, progress)).toBe(false); // still short of 14
    expect(isAchievedNow(streakRule, 14, progress)).toBe(true);
  });

  it('non-repeatable badge never re-fires once achieved', () => {
    const progress = { userId: 'u1', milestoneId: 'cumulative-suggestions-10', progressCurrent: 10, progressTarget: 10, achieved: true, timesAchieved: 1 };
    expect(isAchievedNow(badgeRule, 999, progress)).toBe(false);
  });

  it('non-repeatable badge fires once target is reached', () => {
    expect(isAchievedNow(badgeRule, 10, undefined)).toBe(true);
    expect(isAchievedNow(badgeRule, 9, undefined)).toBe(false);
  });
});
