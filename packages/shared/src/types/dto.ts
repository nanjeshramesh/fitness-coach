import { Goal, HealthAggregate, Rating } from './domain';
import { SuggestionResult } from './recommendation';

export interface UpdateGoalRequest {
  goal: Goal;
}

export interface HealthSampleBatch {
  source: 'apple_health' | 'samsung_health';
  date: string; // YYYY-MM-DD, the day these samples belong to
  samples: Record<string, unknown>[]; // raw platform-native sample payloads, stored as-is
  aggregateUpdate?: Partial<
    Pick<
      HealthAggregate,
      | 'steps'
      | 'restingHR'
      | 'avgHR'
      | 'sleepMinutes'
      | 'sleepQualityScore'
      | 'workoutMinutes'
      | 'workoutTypes'
      | 'hrv'
    >
  >;
}

export interface SelfReportRequest {
  date: string;
  painSelfReport?: number;
  sorenessSelfReport?: number;
}

export interface SuggestionFeedbackRequest {
  activityId: string;
  category: string;
  rating: Rating;
}

export interface KudosResponse {
  total: number;
  history?: { title: string; kudosReward: number; achievedAt: string }[];
}

export type SuggestionResultDto = SuggestionResult;
