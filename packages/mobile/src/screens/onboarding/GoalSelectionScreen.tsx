import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Goal, UserProfile } from '@fitness-coach/shared';
import { useAuth } from '../../state/AuthContext';
import { GOAL_OPTIONS } from './goalOptions';

interface Props {
  onComplete: (profile: UserProfile) => void;
}

export function GoalSelectionScreen({ onComplete }: Props): React.JSX.Element {
  const { apiClient } = useAuth();
  const [submittingGoal, setSubmittingGoal] = useState<Goal | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function selectGoal(goal: Goal): Promise<void> {
    setError(null);
    setSubmittingGoal(goal);
    try {
      const profile = await apiClient.updateGoal({ goal });
      onComplete(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your goal');
      setSubmittingGoal(null);
    }
  }

  return (
    <View style={{ flex: 1, padding: 24, gap: 12, justifyContent: 'center' }}>
      <Text style={{ fontSize: 22, fontWeight: '600', marginBottom: 8 }}>What's your goal?</Text>
      {error ? <Text style={{ color: 'red' }}>{error}</Text> : null}
      {GOAL_OPTIONS.map((goal) => (
        <Pressable
          key={goal.value}
          onPress={() => selectGoal(goal.value)}
          disabled={submittingGoal !== null}
          style={{ borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 16, opacity: submittingGoal && submittingGoal !== goal.value ? 0.5 : 1 }}
        >
          <Text style={{ fontSize: 16, fontWeight: '600' }}>{goal.label}</Text>
          <Text style={{ color: '#666' }}>{goal.description}</Text>
        </Pressable>
      ))}
    </View>
  );
}
