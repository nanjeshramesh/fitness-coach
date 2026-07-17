export type Goal = 'pickleball' | 'swimming' | 'sleep' | 'recovery' | 'overall';

export type Rating = 'helpful' | 'too_easy' | 'too_hard' | 'painful';

export type Intensity = 'low' | 'medium' | 'high';

export interface UserProfile {
  userId: string;
  email: string;
  displayName?: string;
  currentGoal?: Goal;
  goalSetAt?: string;
  timezone?: string;
  createdAt: string;
}

export interface HealthAggregate {
  userId: string;
  date: string; // YYYY-MM-DD
  steps?: number;
  restingHR?: number;
  avgHR?: number;
  sleepMinutes?: number;
  sleepQualityScore?: number;
  workoutMinutes?: number;
  workoutTypes?: string[];
  hrv?: number;
  painSelfReport?: number; // 0-10
  sorenessSelfReport?: number; // 0-10
  source?: 'apple_health' | 'samsung_health' | 'manual';
  updatedAt: string;
}

export type DerivedSignalKey =
  | 'kneeStrainRisk'
  | 'shoulderStrainRisk'
  | 'sleepDebtScore'
  | 'recoveryNeed'
  | 'overallActivityLevel';

export type DerivedSignals = Record<DerivedSignalKey, number>;

export interface ActivitySignalCondition {
  signal: DerivedSignalKey;
  op: '>=' | '<=' | '==';
  value: number;
}

export interface ActivityCatalogEntry {
  activityId: string;
  title: string;
  description: string;
  goalTags: Goal[];
  category: string;
  targetSignals: ActivitySignalCondition[];
  intensity: Intensity;
  bodyArea: string[];
  durationMinutes: number;
  instructions: string[];
  version: number;
  isActive: boolean;
}

export interface FeedbackEvent {
  userId: string;
  timestamp: string;
  activityId: string;
  category: string;
  rating: Rating;
  goalAtTimeOfSuggestion: Goal;
  notes?: string;
}

export type MilestoneType = 'streak' | 'cumulative' | 'pain_free_stretch';

export type MilestoneMetric =
  | 'workout_days'
  | 'suggestions_completed'
  | 'kudos_earned'
  | 'pain_free_days';

export interface MilestoneRule {
  milestoneId: string;
  title: string;
  description: string;
  type: MilestoneType;
  metric: MilestoneMetric;
  target: number;
  kudosReward: number;
  repeatable: boolean;
}

export interface MilestoneProgress {
  userId: string;
  milestoneId: string;
  progressCurrent: number;
  progressTarget: number;
  achieved: boolean;
  achievedAt?: string;
  timesAchieved: number;
}

export interface KudosAward {
  userId: string;
  timestamp: string;
  awardId: string;
  milestoneId: string;
  title: string;
  kudosReward: number;
  newTotal: number;
}
