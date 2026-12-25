import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { useChannels } from '@/components/live/use-live';
import { downloadsAvailable } from '@/lib/downloads';
import { colors } from '@/theme';

type IconName = keyof typeof Ionicons.glyphMap;

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  return <Ionicons name={name} color={color as string} size={size} />;
}

const icon = (name: IconName) =>
  function Icon({ color, size }: { color: ColorValue; size: number }) {
    return <TabIcon name={name} color={color} size={size} />;
  };

export default function TabLayout() {
  const channels = useChannels();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.background, borderTopColor: colors.border },
        sceneStyle: { backgroundColor: colors.background },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="libraries" options={{ title: 'Libraries', tabBarIcon: icon('albums-outline') }} />
      {/* Only where this person has channels. */}
      <Tabs.Screen
        name="live"
        options={{ title: 'Live TV', tabBarIcon: icon('tv-outline'), href: channels.data?.length ? undefined : null }}
      />
      <Tabs.Screen name="search" options={{ title: 'Search', tabBarIcon: icon('search-outline') }} />
      {/* What's on the phone, also from older servers and without a connection; not where downloads don't work. */}
      <Tabs.Screen
        name="downloads"
        options={{ title: 'Downloads', tabBarIcon: icon('download-outline'), href: downloadsAvailable ? undefined : null }}
      />
    </Tabs>
  );
}
