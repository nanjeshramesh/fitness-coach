import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { TodaysSuggestionScreen } from '../screens/home/TodaysSuggestionScreen';
import { HistoryScreen } from '../screens/history/HistoryScreen';
import { KudosScreen } from '../screens/kudos/KudosScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';

export type MainTabParamList = {
  Home: undefined;
  History: undefined;
  Kudos: undefined;
  Settings: undefined;
};

const Tab = createBottomTabNavigator<MainTabParamList>();

export function MainTabNavigator(): React.JSX.Element {
  return (
    <Tab.Navigator>
      <Tab.Screen name="Home" component={TodaysSuggestionScreen} options={{ title: "Today" }} />
      <Tab.Screen name="History" component={HistoryScreen} />
      <Tab.Screen name="Kudos" component={KudosScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}
