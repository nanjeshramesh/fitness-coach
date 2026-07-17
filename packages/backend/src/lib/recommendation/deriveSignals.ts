import { DerivedSignals, HealthAggregate } from '@fitness-coach/shared';

const SLEEP_TARGET_MINUTES = 480; // 8h
const OVERUSE_WORKOUT_MINUTES = 60;
const STEPS_TARGET = 10000;
const WORKOUT_MINUTES_TARGET = 45;

const clamp0to10 = (n: number) => Math.max(0, Math.min(10, n));

function average(aggregates: HealthAggregate[], pick: (a: HealthAggregate) => number | undefined): number {
  const values = aggregates.map(pick).filter((v): v is number => v !== undefined);
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function hasWorkoutTypeContaining(aggregates: HealthAggregate[], needle: string): boolean {
  return aggregates.some((a) => a.workoutTypes?.some((w) => w.toLowerCase().includes(needle)));
}

/**
 * Hand-tunable v1 heuristics turning ~14 days of raw aggregates into 0-10
 * risk/need scores the rule-based engine scores activities against. Not
 * personalized (e.g. HRV baselines vary a lot per person) — that's exactly
 * the gap a future ML-based RecommendationEngine (see index.ts) would close.
 */
export function deriveSignals(recentAggregates: HealthAggregate[]): DerivedSignals {
  if (recentAggregates.length === 0) {
    return { kneeStrainRisk: 0, shoulderStrainRisk: 0, sleepDebtScore: 0, recoveryNeed: 0, overallActivityLevel: 0 };
  }

  const avgPain = average(recentAggregates, (a) => a.painSelfReport);
  const avgSoreness = average(recentAggregates, (a) => a.sorenessSelfReport);
  const avgWorkoutMinutes = average(recentAggregates, (a) => a.workoutMinutes);
  const avgSleepMinutes = average(recentAggregates, (a) => a.sleepMinutes);
  const avgSteps = average(recentAggregates, (a) => a.steps);

  const overuseBump = avgWorkoutMinutes > OVERUSE_WORKOUT_MINUTES ? 2 : 0;
  const painAndSoreness = (avgPain + avgSoreness) / 2;

  const kneeStrainRisk = clamp0to10(
    painAndSoreness +
      overuseBump +
      (hasWorkoutTypeContaining(recentAggregates, 'pickleball') || hasWorkoutTypeContaining(recentAggregates, 'running')
        ? 1
        : 0),
  );

  const shoulderStrainRisk = clamp0to10(
    painAndSoreness + overuseBump + (hasWorkoutTypeContaining(recentAggregates, 'swim') ? 1 : 0),
  );

  const sleepDebtScore = clamp0to10((SLEEP_TARGET_MINUTES - avgSleepMinutes) / 12);

  const recoveryNeed = clamp0to10(avgPain * 0.6 + avgSoreness * 0.6 + overuseBump);

  const overallActivityLevel = clamp0to10(
    (avgSteps / STEPS_TARGET) * 5 + (avgWorkoutMinutes / WORKOUT_MINUTES_TARGET) * 5,
  );

  return { kneeStrainRisk, shoulderStrainRisk, sleepDebtScore, recoveryNeed, overallActivityLevel };
}
