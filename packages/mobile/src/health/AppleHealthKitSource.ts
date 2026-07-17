import AppleHealthKit, { HealthInputOptions, HealthKitPermissions, HealthValue } from 'react-native-health';
import { DailyHealthSummary, HealthDataSource } from './HealthDataSource';

const PERMISSIONS: HealthKitPermissions = {
  permissions: {
    read: [
      AppleHealthKit.Constants.Permissions.StepCount,
      AppleHealthKit.Constants.Permissions.HeartRate,
      AppleHealthKit.Constants.Permissions.RestingHeartRate,
      AppleHealthKit.Constants.Permissions.HeartRateVariability,
      AppleHealthKit.Constants.Permissions.SleepAnalysis,
      AppleHealthKit.Constants.Permissions.Workout,
    ],
    write: [],
  },
};

function dayRange(date: string): { startDate: string; endDate: string } {
  return { startDate: `${date}T00:00:00.000Z`, endDate: `${date}T23:59:59.999Z` };
}

function average(values: number[]): number | undefined {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : undefined;
}

/**
 * iOS HealthKit implementation. Not exercised end-to-end in this
 * environment (no Xcode/simulator) — verify against a real device once
 * native linking (`pod install`, HealthKit entitlement, Info.plist usage
 * descriptions) is set up. See ARCHITECTURE.md.
 */
export class AppleHealthKitSource implements HealthDataSource {
  readonly platform = 'apple_health' as const;

  isAvailable(): Promise<boolean> {
    return new Promise((resolve) => {
      AppleHealthKit.isAvailable((_err, available) => resolve(Boolean(available)));
    });
  }

  requestPermissions(): Promise<boolean> {
    return new Promise((resolve) => {
      AppleHealthKit.initHealthKit(PERMISSIONS, (err) => resolve(!err));
    });
  }

  async summarizeDay(date: string): Promise<DailyHealthSummary> {
    const range = dayRange(date);

    const [steps, restingHR, heartRateSamples, sleepMinutes, workouts] = await Promise.all([
      this.getStepCount(range),
      this.getRestingHeartRate(range),
      this.getHeartRateSamples(range),
      this.getSleepMinutes(range),
      this.getWorkouts(range),
    ]);

    return {
      date,
      steps,
      restingHR,
      avgHR: average(heartRateSamples.map((s) => s.value)),
      sleepMinutes,
      workoutMinutes: workouts.totalMinutes,
      workoutTypes: workouts.types,
    };
  }

  private getStepCount(options: HealthInputOptions): Promise<number | undefined> {
    return new Promise((resolve) => {
      AppleHealthKit.getStepCount(options, (err, result) => resolve(err ? undefined : result.value));
    });
  }

  private getRestingHeartRate(options: HealthInputOptions): Promise<number | undefined> {
    return new Promise((resolve) => {
      AppleHealthKit.getRestingHeartRate(options, (err, result) => resolve(err ? undefined : result.value));
    });
  }

  private getHeartRateSamples(options: HealthInputOptions): Promise<HealthValue[]> {
    return new Promise((resolve) => {
      AppleHealthKit.getHeartRateSamples(options, (err, results) => resolve(err ? [] : results));
    });
  }

  private getSleepMinutes(options: HealthInputOptions): Promise<number | undefined> {
    return new Promise((resolve) => {
      AppleHealthKit.getSleepSamples(options, (err, results) => {
        if (err || results.length === 0) return resolve(undefined);
        const totalMs = results.reduce(
          (sum, s) => sum + (new Date(s.endDate).getTime() - new Date(s.startDate).getTime()),
          0,
        );
        resolve(Math.round(totalMs / 60000));
      });
    });
  }

  private getWorkouts(options: HealthInputOptions): Promise<{ totalMinutes: number | undefined; types: string[] }> {
    return new Promise((resolve) => {
      AppleHealthKit.getAnchoredWorkouts(options, (err, results) => {
        if (err || !results?.data?.length) return resolve({ totalMinutes: undefined, types: [] });
        const totalMinutes = Math.round(results.data.reduce((sum, w) => sum + w.duration, 0) / 60);
        const types = [...new Set(results.data.map((w) => w.activityName))];
        resolve({ totalMinutes, types });
      });
    });
  }
}
