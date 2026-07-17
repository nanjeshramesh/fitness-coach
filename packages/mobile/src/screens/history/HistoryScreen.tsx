import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Text, View } from 'react-native';
import { FeedbackEvent } from '@fitness-coach/shared';
import { useAuth } from '../../state/AuthContext';

const RATING_LABEL: Record<FeedbackEvent['rating'], string> = {
  helpful: '👍 Helpful',
  too_easy: '😌 Too Easy',
  too_hard: '😓 Too Hard',
  painful: '⚠️ Painful',
};

export function HistoryScreen(): React.JSX.Element {
  const { apiClient } = useAuth();
  const [feedback, setFeedback] = useState<FeedbackEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiClient
      .getFeedbackHistory()
      .then((result) => setFeedback(result.feedback as FeedbackEvent[]))
      .finally(() => setLoading(false));
  }, [apiClient]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, padding: 24 }}>
      <Text style={{ fontSize: 20, fontWeight: '600', marginBottom: 12 }}>Activity History</Text>
      <FlatList
        data={feedback}
        keyExtractor={(item) => item.timestamp}
        renderItem={({ item }) => (
          <View style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#eee' }}>
            <Text style={{ fontWeight: '600' }}>{item.category}</Text>
            <Text style={{ color: '#666' }}>
              {RATING_LABEL[item.rating]} · {new Date(item.timestamp).toLocaleDateString()}
            </Text>
          </View>
        )}
        ListEmptyComponent={<Text style={{ color: '#666' }}>No activity yet.</Text>}
      />
    </View>
  );
}
