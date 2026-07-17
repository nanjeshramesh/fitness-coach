import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Button, ScrollView, Text, View } from 'react-native';
import { Rating, SuggestionResultDto } from '@fitness-coach/shared';
import { useAuth } from '../../state/AuthContext';

const RATING_OPTIONS: { value: Rating; label: string }[] = [
  { value: 'helpful', label: '👍 Helpful' },
  { value: 'too_easy', label: '😌 Too Easy' },
  { value: 'too_hard', label: '😓 Too Hard' },
  { value: 'painful', label: '⚠️ Painful' },
];

export function TodaysSuggestionScreen(): React.JSX.Element {
  const { apiClient } = useAuth();
  const [suggestion, setSuggestion] = useState<SuggestionResultDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submittingRating, setSubmittingRating] = useState<Rating | null>(null);
  const [lastRating, setLastRating] = useState<Rating | null>(null);

  const loadSuggestion = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiClient.getSuggestion();
      setSuggestion(result);
      setLastRating(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load a suggestion');
    } finally {
      setLoading(false);
    }
  }, [apiClient]);

  useEffect(() => {
    loadSuggestion();
  }, [loadSuggestion]);

  async function rate(rating: Rating): Promise<void> {
    if (!suggestion) return;
    setSubmittingRating(rating);
    try {
      await apiClient.submitSuggestionFeedback({
        activityId: suggestion.chosen.activityId,
        category: suggestion.chosen.category,
        rating,
      });
      setLastRating(rating);
      // Re-fetch so a "painful"/"too_hard" rating visibly swaps the
      // strategy on the next suggestion, right away.
      await loadSuggestion();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit feedback');
    } finally {
      setSubmittingRating(null);
    }
  }

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (error) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
        <Text style={{ color: 'red' }}>{error}</Text>
        <Button title="Retry" onPress={loadSuggestion} />
      </View>
    );
  }

  if (!suggestion) return <View />;

  return (
    <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
      {lastRating ? (
        <Text style={{ color: 'green' }}>Thanks for the feedback — here's what's next.</Text>
      ) : null}
      <Text style={{ fontSize: 22, fontWeight: '600' }}>{suggestion.chosen.title}</Text>
      <Text style={{ color: '#666' }}>{suggestion.chosen.description}</Text>
      <Text style={{ fontStyle: 'italic' }}>{suggestion.reasoning}</Text>
      <Text style={{ fontWeight: '600' }}>Instructions</Text>
      {suggestion.chosen.instructions.map((step, i) => (
        <Text key={i}>
          {i + 1}. {step}
        </Text>
      ))}
      <Text style={{ marginTop: 16, fontWeight: '600' }}>How did it go?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {RATING_OPTIONS.map((option) => (
          <Button
            key={option.value}
            title={option.label}
            onPress={() => rate(option.value)}
            disabled={submittingRating !== null}
          />
        ))}
      </View>
    </ScrollView>
  );
}
