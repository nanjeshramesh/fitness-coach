import {
  ActivityCatalogEntry,
  ActivitySignalCondition,
  DerivedSignals,
  FeedbackEvent,
  Goal,
  Intensity,
  RecommendationEngine,
  ScoredAlternate,
  ScoringInput,
  SuggestionResult,
} from '@fitness-coach/shared';

const INTENSITY_RANK: Record<Intensity, number> = { low: 0, medium: 1, high: 2 };
const RECENT_FEEDBACK_WINDOW = 3;

type ReasonTag = 'none' | 'too_hard' | 'helpful' | 'too_easy';

interface CategoryOutcome {
  excluded: boolean;
  multiplier: number;
  biasHigherIntensity: boolean;
  reasonTag: ReasonTag;
}

const NEUTRAL_OUTCOME: CategoryOutcome = { excluded: false, multiplier: 1, biasHigherIntensity: false, reasonTag: 'none' };

/**
 * Looks only at the last 3 feedback events *for this category* (feedback
 * must already be sorted newest-first). This is the "switch strategy"
 * behavior: one painful rating is enough to drop a category entirely for
 * this suggestion, so a different category naturally rises to the top.
 */
function evaluateCategory(category: string, feedbackNewestFirst: FeedbackEvent[]): CategoryOutcome {
  const recent = feedbackNewestFirst.filter((f) => f.category === category).slice(0, RECENT_FEEDBACK_WINDOW);
  if (recent.length === 0) return NEUTRAL_OUTCOME;

  if (recent.some((f) => f.rating === 'painful')) {
    return { excluded: true, multiplier: 0, biasHigherIntensity: false, reasonTag: 'none' };
  }
  if (recent.filter((f) => f.rating === 'too_hard').length >= 2) {
    return { excluded: false, multiplier: 0.2, biasHigherIntensity: false, reasonTag: 'too_hard' };
  }
  if (recent.filter((f) => f.rating === 'helpful').length >= 2) {
    return { excluded: false, multiplier: 1.3, biasHigherIntensity: false, reasonTag: 'helpful' };
  }
  if (recent.filter((f) => f.rating === 'too_easy').length >= 2) {
    return { excluded: false, multiplier: 1.0, biasHigherIntensity: true, reasonTag: 'too_easy' };
  }
  return NEUTRAL_OUTCOME;
}

function conditionMatches(signals: DerivedSignals, condition: ActivitySignalCondition): boolean {
  const value = signals[condition.signal];
  switch (condition.op) {
    case '>=':
      return value >= condition.value;
    case '<=':
      return value <= condition.value;
    case '==':
      return value === condition.value;
  }
}

function scoreActivity(activity: ActivityCatalogEntry, signals: DerivedSignals, outcome: CategoryOutcome): number {
  const matchingConditions = activity.targetSignals.filter((c) => conditionMatches(signals, c)).length;
  let score = (1.0 + 2.0 * matchingConditions) * outcome.multiplier;
  if (outcome.biasHigherIntensity) {
    score += INTENSITY_RANK[activity.intensity] * 0.5;
  }
  return score;
}

function buildReasoning(opts: {
  goal: Goal;
  isColdStart: boolean;
  usedFallback: boolean;
  chosen: ActivityCatalogEntry;
  outcome: CategoryOutcome;
  excludedCategories: string[];
}): string {
  const { isColdStart, usedFallback, chosen, outcome, excludedCategories } = opts;

  if (usedFallback) {
    return `Recent feedback on your usual routines has been rough, so we're switching strategy and starting gentle with "${chosen.title}".`;
  }
  if (isColdStart) {
    return `No feedback yet, so we're starting with a manageable baseline: "${chosen.title}".`;
  }
  if (excludedCategories.length > 0 && !excludedCategories.includes(chosen.category)) {
    return `${excludedCategories.join('/')} activities haven't been working, so we switched strategy to "${chosen.category}" with "${chosen.title}".`;
  }
  switch (outcome.reasonTag) {
    case 'too_hard':
      return `${chosen.category} exercises have felt too hard lately, so we eased off before suggesting "${chosen.title}".`;
    case 'helpful':
      return `${chosen.category} activities have been working well for you, so we're building on that with "${chosen.title}".`;
    case 'too_easy':
      return `Recent ${chosen.category} activities felt too easy, so we picked something a bit more challenging: "${chosen.title}".`;
    default:
      return `Based on your recent activity, "${chosen.title}" is the best match for your goal right now.`;
  }
}

export class RuleBasedEngine implements RecommendationEngine {
  suggest(input: ScoringInput): SuggestionResult {
    const { goal, derivedSignals, recentFeedback, catalog } = input;

    let eligible = catalog.filter((a) => a.isActive && a.goalTags.includes(goal));
    if (eligible.length === 0) {
      throw new Error(`No active catalog entries tagged for goal "${goal}"`);
    }

    const feedbackNewestFirst = [...recentFeedback].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const isColdStart = feedbackNewestFirst.length === 0;

    if (isColdStart) {
      const lowIntensityOnly = eligible.filter((a) => a.intensity === 'low');
      if (lowIntensityOnly.length > 0) eligible = lowIntensityOnly;
    }

    const outcomeByCategory = new Map<string, CategoryOutcome>();
    const outcomeFor = (category: string): CategoryOutcome => {
      let outcome = outcomeByCategory.get(category);
      if (!outcome) {
        outcome = evaluateCategory(category, feedbackNewestFirst);
        outcomeByCategory.set(category, outcome);
      }
      return outcome;
    };

    let candidates = eligible.filter((a) => !outcomeFor(a.category).excluded);

    // Every matching category has collected painful feedback — fall back to
    // the gentlest option in the goal so the user still gets a suggestion.
    const usedFallback = candidates.length === 0;
    if (usedFallback) {
      candidates = eligible;
    }

    const scored: ScoredAlternate[] = candidates
      .map((activity) => ({
        activity,
        score: usedFallback ? 0 : scoreActivity(activity, derivedSignals, outcomeFor(activity.category)),
      }))
      .sort(
        (a, b) => b.score - a.score || INTENSITY_RANK[a.activity.intensity] - INTENSITY_RANK[b.activity.intensity],
      );

    const [chosen, ...alternates] = scored;
    const excludedCategories = [...outcomeByCategory.entries()].filter(([, o]) => o.excluded).map(([c]) => c);

    return {
      chosen: chosen.activity,
      score: chosen.score,
      reasoning: buildReasoning({
        goal,
        isColdStart,
        usedFallback,
        chosen: chosen.activity,
        outcome: usedFallback ? NEUTRAL_OUTCOME : outcomeFor(chosen.activity.category),
        excludedCategories,
      }),
      alternates: alternates.slice(0, 2),
    };
  }
}
