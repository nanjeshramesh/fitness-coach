import { getSdkStatus, initialize, readRecords, requestPermission, SdkAvailabilityStatus } from 'react-native-health-connect';
import { DailyHealthSummary, HealthDataSource } from './HealthDataSource';

const READ_PERMISSIONS = (['Steps', 'HeartRate', 'RestingHeartRate', 'SleepSession', 'ExerciseSession'] as const).map(
  (recordType) => ({ accessType: 'read' as const, recordType }),
);

function dayRange(date: string): { operator: 'between'; startTime: string; endTime: string } {
  return { operator: 'between', startTime: `${date}T00:00:00.000Z`, endTime: `${date}T23:59:59.999Z` };
}

function average(values: number[]): number | undefined {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : undefined;
}

function minutesBetween(startTime: string, endTime: string): number {
  return Math.round((new Date(endTime).getTime() - new Date(startTime).getTime()) / 60000);
}

/**
 * Android Health Connect implementation (the modern replacement for the
 * standalone Samsung Health SDK — Samsung Health itself writes into
 * Health Connect on recent devices). Not exercised end-to-end in this
 * environment (no Android Studio/emulator) — verify once native setup
 * (Health Connect permissions declaration, min SDK version) is done. See
 * ARCHITECTURE.md.
 */
export class SamsungHealthConnectSource implements HealthDataSource {
  readonly platform = 'samsung_health' as const;

  async isAvailable(): Promise<boolean> {
    const status = await getSdkStatus();
    return status === SdkAvailabilityStatus.SDK_AVAILABLE;
  }

  async requestPermissions(): Promise<boolean> {
    const initialized = await initialize();
    if (!initialized) return false;
    const granted = await requestPermission(READ_PERMISSIONS);
    return granted.length === READ_PERMISSIONS.length;
  }

  async summarizeDay(date: string): Promise<DailyHealthSummary> {
    const timeRangeFilter = dayRange(date);

    const [stepsResult, heartRateResult, restingHRResult, sleepResult, exerciseResult] = await Promise.all([
      readRecords('Steps', { timeRangeFilter }),
      readRecords('HeartRate', { timeRangeFilter }),
      readRecords('RestingHeartRate', { timeRangeFilter }),
      readRecords('SleepSession', { timeRangeFilter }),
      readRecords('ExerciseSession', { timeRangeFilter }),
    ]);

    const steps = stepsResult.records.reduce((sum, r) => sum + r.count, 0) || undefined;

    const allHeartRateSamples = heartRateResult.records.flatMap((r) => r.samples.map((s) => s.beatsPerMinute));
    const avgHR = average(allHeartRateSamples);

    const restingHR = average(restingHRResult.records.map((r) => r.beatsPerMinute));

    const sleepMinutes =
      sleepResult.records.reduce((sum, r) => sum + minutesBetween(r.startTime, r.endTime), 0) || undefined;

    const workoutMinutes =
      exerciseResult.records.reduce((sum, r) => sum + minutesBetween(r.startTime, r.endTime), 0) || undefined;
    const workoutTypes = [...new Set(exerciseResult.records.map((r) => r.title).filter((t): t is string => Boolean(t)))];

    return { date, steps, restingHR, avgHR, sleepMinutes, workoutMinutes, workoutTypes };
  }
}
