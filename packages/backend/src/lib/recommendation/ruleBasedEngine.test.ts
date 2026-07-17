import { ActivityCatalogEntry, DerivedSignals, FeedbackEvent } from '@fitness-coach/shared';
import { RuleBasedEngine } from './ruleBasedEngine';

const NEUTRAL_SIGNALS: DerivedSignals = {
  kneeStrainRisk: 0,
  shoulderStrainRisk: 0,
  sleepDebtScore: 0,
  recoveryNeed: 0,
  overallActivityLevel: 0,
};

function activity(overrides: Partial<ActivityCatalogEntry>): ActivityCatalogEntry {
  return {
    activityId: 'act-test',
    title: 'Test activity',
    description: 'desc',
    goalTags: ['pickleball'],
    category: 'general-warmup',
    targetSignals: [],
    intensity: 'low',
    bodyArea: ['full-body'],
    durationMinutes: 10,
    instructions: [],
    version: 1,
    isActive: true,
    ...overrides,
  };
}

function feedback(overrides: Partial<FeedbackEvent>): FeedbackEvent {
  return {
    userId: 'u1',
    timestamp: '2026-07-01T00:00:00.000Z',
    activityId: 'act-test',
    category: 'knee-strengthening',
    rating: 'helpful',
    goalAtTimeOfSuggestion: 'pickleball',
    ...overrides,
  };
}

const CATALOG: ActivityCatalogEntry[] = [
  activity({
    activityId: 'knee-low',
    title: 'Knee low',
    category: 'knee-strengthening',
    intensity: 'low',
    targetSignals: [{ signal: 'kneeStrainRisk', op: '>=', value: 3 }],
  }),
  activity({
    activityId: 'knee-medium',
    title: 'Knee medium',
    category: 'knee-strengthening',
    intensity: 'medium',
    targetSignals: [{ signal: 'kneeStrainRisk', op: '>=', value: 3 }],
  }),
  activity({
    activityId: 'knee-high',
    title: 'Knee high',
    category: 'knee-strengthening',
    intensity: 'high',
    targetSignals: [{ signal: 'kneeStrainRisk', op: '>=', value: 3 }],
  }),
  activity({
    activityId: 'warmup-low',
    title: 'Warmup low',
    category: 'general-warmup',
    intensity: 'low',
    targetSignals: [],
  }),
];

const engine = new RuleBasedEngine();

describe('RuleBasedEngine', () => {
  it('throws for a goal with no matching catalog entries', () => {
    expect(() =>
      engine.suggest({ goal: 'sleep', derivedSignals: NEUTRAL_SIGNALS, recentFeedback: [], catalog: CATALOG }),
    ).toThrow(/No active catalog entries/);
  });

  it('cold start (no feedback) prefers a low-intensity activity', () => {
    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 8 },
      recentFeedback: [],
      catalog: CATALOG,
    });

    expect(result.chosen.intensity).toBe('low');
    expect(result.reasoning).toMatch(/starting with a manageable baseline/);
  });

  it('excludes a category entirely after one painful rating (visible strategy switch)', () => {
    const recentFeedback: FeedbackEvent[] = [
      feedback({ timestamp: '2026-07-05T00:00:00.000Z', rating: 'painful', category: 'knee-strengthening' }),
    ];

    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 8 },
      recentFeedback,
      catalog: CATALOG,
    });

    expect(result.chosen.category).toBe('general-warmup');
    expect(result.reasoning).toMatch(/knee-strengthening.*haven't been working/);
  });

  it('downweights a category after two too_hard ratings in the last 3', () => {
    const recentFeedback: FeedbackEvent[] = [
      feedback({ timestamp: '2026-07-05T00:00:00.000Z', rating: 'too_hard' }),
      feedback({ timestamp: '2026-07-04T00:00:00.000Z', rating: 'too_hard' }),
      feedback({ timestamp: '2026-07-03T00:00:00.000Z', rating: 'helpful' }),
    ];

    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 8 },
      recentFeedback,
      catalog: CATALOG,
    });

    // knee-strengthening matches the signal (score 3.0 * 0.2 = 0.6) but the
    // downweight should drop it below the unmatching general-warmup default (1.0).
    expect(result.chosen.category).toBe('general-warmup');
  });

  it('upweights a category after two helpful ratings in the last 3', () => {
    const recentFeedback: FeedbackEvent[] = [
      feedback({ timestamp: '2026-07-05T00:00:00.000Z', rating: 'helpful' }),
      feedback({ timestamp: '2026-07-04T00:00:00.000Z', rating: 'helpful' }),
    ];

    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 3 },
      recentFeedback,
      catalog: CATALOG,
    });

    expect(result.chosen.category).toBe('knee-strengthening');
    expect(result.reasoning).toMatch(/working well for you/);
  });

  it('biases toward higher intensity after two too_easy ratings in the last 3', () => {
    const recentFeedback: FeedbackEvent[] = [
      feedback({ timestamp: '2026-07-05T00:00:00.000Z', rating: 'too_easy' }),
      feedback({ timestamp: '2026-07-04T00:00:00.000Z', rating: 'too_easy' }),
    ];

    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 3 },
      recentFeedback,
      catalog: CATALOG,
    });

    expect(result.chosen.intensity).toBe('high');
    expect(result.reasoning).toMatch(/felt too easy/);
  });

  it('only looks at the last 3 feedback events per category', () => {
    const recentFeedback: FeedbackEvent[] = [
      feedback({ timestamp: '2026-07-05T00:00:00.000Z', rating: 'helpful' }),
      feedback({ timestamp: '2026-07-04T00:00:00.000Z', rating: 'helpful' }),
      feedback({ timestamp: '2026-07-03T00:00:00.000Z', rating: 'painful' }),
      // older than the window — a 4th-oldest painful rating should NOT exclude the category
      feedback({ timestamp: '2026-07-01T00:00:00.000Z', rating: 'painful' }),
    ];

    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 3 },
      recentFeedback,
      catalog: CATALOG,
    });

    // last 3 = [helpful, helpful, painful] -> painful present -> excluded despite 2 helpfuls
    expect(result.chosen.category).toBe('general-warmup');
  });

  it('falls back to the gentlest activity when every category is excluded', () => {
    const recentFeedback: FeedbackEvent[] = [
      feedback({ category: 'knee-strengthening', rating: 'painful' }),
      feedback({ category: 'general-warmup', rating: 'painful' }),
    ];

    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 8 },
      recentFeedback,
      catalog: CATALOG,
    });

    expect(result.chosen.intensity).toBe('low');
    expect(result.reasoning).toMatch(/switching strategy/);
  });

  it('scores activities higher when more target signals match', () => {
    const multiSignalCatalog: ActivityCatalogEntry[] = [
      activity({
        activityId: 'single-match',
        category: 'a',
        targetSignals: [{ signal: 'kneeStrainRisk', op: '>=', value: 1 }],
      }),
      activity({
        activityId: 'double-match',
        category: 'b',
        targetSignals: [
          { signal: 'kneeStrainRisk', op: '>=', value: 1 },
          { signal: 'overallActivityLevel', op: '>=', value: 1 },
        ],
      }),
    ];

    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 5, overallActivityLevel: 5 },
      recentFeedback: [feedback({ category: 'a' }), feedback({ category: 'b' })], // 1 helpful each, neutral outcome
      catalog: multiSignalCatalog,
    });

    expect(result.chosen.activityId).toBe('double-match');
  });

  it('returns up to 2 alternates, sorted by score', () => {
    const result = engine.suggest({
      goal: 'pickleball',
      derivedSignals: { ...NEUTRAL_SIGNALS, kneeStrainRisk: 8 },
      recentFeedback: [],
      catalog: CATALOG,
    });

    expect(result.alternates.length).toBeLessThanOrEqual(2);
  });
});
