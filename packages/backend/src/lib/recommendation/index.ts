import { RecommendationEngine } from '@fitness-coach/shared';
import { RuleBasedEngine } from './ruleBasedEngine';

/**
 * v1 always returns the rule-based engine. A future SageMaker/Bedrock-backed
 * engine implements the same RecommendationEngine interface (suggest(input)
 * -> SuggestionResult) and swaps in here with zero changes to
 * suggestionHandler, once there's enough labeled feedback to train on.
 */
export function getRecommendationEngine(): RecommendationEngine {
  return new RuleBasedEngine();
}

export { deriveSignals } from './deriveSignals';
export { ACTIVITY_CATALOG } from './activityCatalog';
