import { Platform } from 'react-native';
import { HealthDataSource } from './HealthDataSource';
import { AppleHealthKitSource } from './AppleHealthKitSource';
import { SamsungHealthConnectSource } from './SamsungHealthConnectSource';

export type { HealthDataSource, DailyHealthSummary } from './HealthDataSource';

export function getHealthDataSource(): HealthDataSource {
  return Platform.OS === 'ios' ? new AppleHealthKitSource() : new SamsungHealthConnectSource();
}
