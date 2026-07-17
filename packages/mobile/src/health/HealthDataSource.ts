/**
 * Platform-abstraction interface over HealthKit (iOS) / Health Connect
 * (Android). Native module wiring (AppleHealthKitSource, HealthConnectSource)
 * is scaffolded but not exercised end-to-end in this environment — there's
 * no Xcode/Android Studio/simulator here to verify against. See
 * ARCHITECTURE.md for the remaining native setup steps.
 */
export interface DailyHealthSummary {
  date: string; // YYYY-MM-DD
  steps?: number;
  restingHR?: number;
  avgHR?: number;
  sleepMinutes?: number;
  workoutMinutes?: number;
  workoutTypes?: string[];
  hrv?: number;
}

export interface HealthDataSource {
  readonly platform: 'apple_health' | 'samsung_health';
  isAvailable(): Promise<boolean>;
  requestPermissions(): Promise<boolean>;
  /** Summarizes a single calendar day for upload via POST /v1/health-samples. */
  summarizeDay(date: string): Promise<DailyHealthSummary>;
}
