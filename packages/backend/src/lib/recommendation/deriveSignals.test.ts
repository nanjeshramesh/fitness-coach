import { HealthAggregate } from '@fitness-coach/shared';
import { deriveSignals } from './deriveSignals';

function aggregate(overrides: Partial<HealthAggregate>): HealthAggregate {
  return { userId: 'u1', date: '2026-07-01', updatedAt: '2026-07-01T00:00:00.000Z', ...overrides };
}

describe('deriveSignals', () => {
  it('returns all-zero signals with no data', () => {
    expect(deriveSignals([])).toEqual({
      kneeStrainRisk: 0,
      shoulderStrainRisk: 0,
      sleepDebtScore: 0,
      recoveryNeed: 0,
      overallActivityLevel: 0,
    });
  });

  it('raises kneeStrainRisk with pain/soreness and pickleball workouts', () => {
    const signals = deriveSignals([
      aggregate({ painSelfReport: 6, sorenessSelfReport: 6, workoutTypes: ['pickleball'], workoutMinutes: 90 }),
    ]);
    expect(signals.kneeStrainRisk).toBeGreaterThan(6);
    expect(signals.kneeStrainRisk).toBeLessThanOrEqual(10);
  });

  it('raises shoulderStrainRisk for swim workouts with soreness', () => {
    const signals = deriveSignals([aggregate({ sorenessSelfReport: 5, workoutTypes: ['swimming'] })]);
    expect(signals.shoulderStrainRisk).toBeGreaterThan(2.5);
  });

  it('computes sleepDebtScore proportional to the deficit under an 8h target', () => {
    const wellRested = deriveSignals([aggregate({ sleepMinutes: 480 })]);
    const shortSleep = deriveSignals([aggregate({ sleepMinutes: 360 })]);
    expect(wellRested.sleepDebtScore).toBe(0);
    expect(shortSleep.sleepDebtScore).toBeGreaterThan(wellRested.sleepDebtScore);
  });

  it('clamps signals to the 0-10 range even with extreme inputs', () => {
    const signals = deriveSignals([
      aggregate({ painSelfReport: 10, sorenessSelfReport: 10, workoutMinutes: 500, sleepMinutes: 0, steps: 100000 }),
    ]);
    for (const value of Object.values(signals)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(10);
    }
  });

  it('raises overallActivityLevel with more steps and workout minutes', () => {
    const low = deriveSignals([aggregate({ steps: 1000, workoutMinutes: 0 })]);
    const high = deriveSignals([aggregate({ steps: 12000, workoutMinutes: 60 })]);
    expect(high.overallActivityLevel).toBeGreaterThan(low.overallActivityLevel);
  });

  it('averages across multiple days', () => {
    const signals = deriveSignals([
      aggregate({ date: '2026-07-01', painSelfReport: 0 }),
      aggregate({ date: '2026-07-02', painSelfReport: 10 }),
    ]);
    expect(signals.recoveryNeed).toBeCloseTo(3, 1); // avgPain = (0+10)/2 = 5, recoveryNeed = 5*0.6 = 3
  });
});
