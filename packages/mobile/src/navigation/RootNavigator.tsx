import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { UserProfile } from '@fitness-coach/shared';
import { useAuth } from '../state/AuthContext';
import { AuthNavigator } from './AuthNavigator';
import { MainTabNavigator } from './MainTabNavigator';
import { GoalSelectionScreen } from '../screens/onboarding/GoalSelectionScreen';

function LoadingScreen(): React.JSX.Element {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator size="large" />
    </View>
  );
}

export function RootNavigator(): React.JSX.Element {
  const { state, apiClient } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  useEffect(() => {
    if (state.status === 'signedOut') {
      setProfile(null);
      return;
    }
    if (state.status === 'signedIn' && !profile) {
      setLoadingProfile(true);
      apiClient
        .getMe()
        .then(setProfile)
        .finally(() => setLoadingProfile(false));
    }
  }, [state.status, profile, apiClient]);

  return (
    <NavigationContainer>
      {(() => {
        if (state.status === 'signedOut') return <AuthNavigator />;
        if (loadingProfile || !profile) return <LoadingScreen />;
        if (!profile.currentGoal) return <GoalSelectionScreen onComplete={setProfile} />;
        return <MainTabNavigator />;
      })()}
    </NavigationContainer>
  );
}
