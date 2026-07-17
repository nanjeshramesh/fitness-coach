import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Text, View } from 'react-native';
import { KudosResponse } from '@fitness-coach/shared';
import { useAuth } from '../../state/AuthContext';

export function KudosScreen(): React.JSX.Element {
  const { apiClient } = useAuth();
  const [kudos, setKudos] = useState<KudosResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiClient
      .getKudos(true)
      .then(setKudos)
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
      <Text style={{ fontSize: 32, fontWeight: '700' }}>{kudos?.total ?? 0} Kudos</Text>
      <Text style={{ marginTop: 24, fontWeight: '600' }}>Recent achievements</Text>
      <FlatList
        data={kudos?.history ?? []}
        keyExtractor={(item, index) => `${item.title}-${item.achievedAt}-${index}`}
        renderItem={({ item }) => (
          <View style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#eee' }}>
            <Text style={{ fontWeight: '600' }}>{item.title}</Text>
            <Text style={{ color: '#666' }}>
              +{item.kudosReward} Kudos · {new Date(item.achievedAt).toLocaleDateString()}
            </Text>
          </View>
        )}
        ListEmptyComponent={<Text style={{ color: '#666', marginTop: 12 }}>No achievements yet — keep going!</Text>}
      />
    </View>
  );
}
