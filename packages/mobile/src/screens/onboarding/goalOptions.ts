import { Goal } from '@fitness-coach/shared';

export const GOAL_OPTIONS: { value: Goal; label: string; description: string }[] = [
  { value: 'pickleball', label: 'Pickleball Fitness', description: 'Build strength and agility for the court.' },
  { value: 'swimming', label: 'Swimming Fitness', description: 'Improve stroke efficiency and stamina.' },
  { value: 'sleep', label: 'Sleep', description: 'Wind down and improve sleep quality.' },
  { value: 'recovery', label: 'Recovery from Play', description: 'Recover well between sessions.' },
  { value: 'overall', label: 'Overall Health', description: 'General fitness and wellbeing.' },
];
