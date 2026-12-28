import { Tabs } from 'expo-router';

import { colors } from '@/theme';

/** The pages the sidebar lists. Each stays as it was left; back goes to Home. */
export default function MainLayout() {
  return (
    <Tabs
      tabBar={() => null}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="libraries/[id]" />
      <Tabs.Screen name="live" />
      <Tabs.Screen name="radio" />
      <Tabs.Screen name="downloads" />
    </Tabs>
  );
}
