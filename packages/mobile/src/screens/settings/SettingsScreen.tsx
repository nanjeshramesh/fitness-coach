import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Button, Pressable, Text, View } from 'react-native';
import { UserProfile } from '@fitness-coach/shared';
import { useAuth } from '../../state/AuthContext';
import { GOAL_OPTIONS } from '../onboarding/goalOptions';

export function SettingsScreen(): React.JSX.Element {
  const { apiClient, signOut } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [changingGoal, setChangingGoal] = useState(false);

  useEffect(() => {
    apiClient
      .getMe()
      .then(setProfile)
      .finally(() => setLoading(false));
  }, [apiClient]);

  async function changeGoal(goal: UserProfile['currentGoal']): Promise<void> {
    if (!goal) return;
    const updated = await apiClient.updateGoal({ goal });
    setProfile(updated);
    setChangingGoal(false);
  }

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const currentGoalLabel = GOAL_OPTIONS.find((g) => g.value === profile?.currentGoal)?.label;

  return (
    <View style={{ flex: 1, padding: 24, gap: 16 }}>
      <Text style={{ fontSize: 20, fontWeight: '600' }}>Settings</Text>
      <Text>Email: {profile?.email}</Text>

      <Text style={{ fontWeight: '600', marginTop: 12 }}>Goal: {currentGoalLabel ?? 'Not set'}</Text>
      {changingGoal ? (
        <View style={{ gap: 8 }}>
          {GOAL_OPTIONS.map((goal) => (
            <Pressable
              key={goal.value}
              onPress={() => changeGoal(goal.value)}
              style={{ borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12 }}
            >
              <Text>{goal.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Button title="Change goal" onPress={() => setChangingGoal(true)} />
      )}

      <View style={{ marginTop: 32 }}>
        <Button title="Sign Out" color="#c0392b" onPress={signOut} />
      </View>
    </View>
  );
}
