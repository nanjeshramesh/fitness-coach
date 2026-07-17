import { MilestoneRule } from '@fitness-coach/shared';

/**
 * Hand-authored — these change rarely enough to ship via deploy rather
 * than needing their own DynamoDB table. Progress/achievement state lives
 * in fc-kudos-ledger, keyed by milestoneId.
 */
export const MILESTONE_RULES: MilestoneRule[] = [
  {
    milestoneId: 'streak-workout-7',
    title: '7-Day Streak',
    description: 'Log a workout 7 days in a row.',
    type: 'streak',
    metric: 'workout_days',
    target: 7,
    kudosReward: 20,
    repeatable: true,
  },
  {
    milestoneId: 'streak-workout-30',
    title: '30-Day Streak',
    description: 'Log a workout 30 days in a row.',
    type: 'streak',
    metric: 'workout_days',
    target: 30,
    kudosReward: 100,
    repeatable: true,
  },
  {
    milestoneId: 'cumulative-suggestions-10',
    title: 'Getting Started',
    description: 'Rate 10 suggested activities.',
    type: 'cumulative',
    metric: 'suggestions_completed',
    target: 10,
    kudosReward: 15,
    repeatable: false,
  },
  {
    milestoneId: 'cumulative-suggestions-50',
    title: 'Committed',
    description: 'Rate 50 suggested activities.',
    type: 'cumulative',
    metric: 'suggestions_completed',
    target: 50,
    kudosReward: 50,
    repeatable: false,
  },
  {
    milestoneId: 'pain-free-7',
    title: '7 Pain-Free Days',
    description: 'Go 7 consecutive days without reporting pain.',
    type: 'pain_free_stretch',
    metric: 'pain_free_days',
    target: 7,
    kudosReward: 15,
    repeatable: true,
  },
  {
    milestoneId: 'pain-free-14',
    title: '14 Pain-Free Days',
    description: 'Go 14 consecutive days without reporting pain.',
    type: 'pain_free_stretch',
    metric: 'pain_free_days',
    target: 14,
    kudosReward: 30,
    repeatable: true,
  },
  {
    milestoneId: 'kudos-century-club',
    title: 'Century Club',
    description: 'Earn 100 total Kudos.',
    type: 'cumulative',
    metric: 'kudos_earned',
    target: 100,
    kudosReward: 25,
    repeatable: false,
  },
];
