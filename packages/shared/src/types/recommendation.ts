import { ActivityCatalogEntry, DerivedSignals, FeedbackEvent, Goal } from './domain';

export interface ScoringInput {
  goal: Goal;
  derivedSignals: DerivedSignals;
  recentFeedback: FeedbackEvent[];
  catalog: ActivityCatalogEntry[];
}

export interface ScoredAlternate {
  activity: ActivityCatalogEntry;
  score: number;
}

export interface SuggestionResult {
  chosen: ActivityCatalogEntry;
  score: number;
  reasoning: string;
  alternates: ScoredAlternate[];
}

export interface RecommendationEngine {
  suggest(input: ScoringInput): SuggestionResult;
}
