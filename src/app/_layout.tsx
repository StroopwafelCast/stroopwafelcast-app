import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ApiError } from '@/api/client';
import { MiniPlayer } from '@/components/audio/mini-player';
import { DeviceNotices } from '@/components/device-notices';
import { Sidebar } from '@/components/sidebar';
import { TaskTap } from '@/components/task-tap';
import { startDownloads } from '@/lib/downloads';
import { appTooOld } from '@/lib/features';
import { watch as watchNetwork } from '@/lib/network';
import { checkReachable, watchReachable } from '@/lib/reachable';
import { loadSession, refreshServer, useSession } from '@/lib/session';
import { sendWatchQueue, startWatchSync } from '@/lib/watch-sync';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
  // A request that got no answer at all throws an Error (the server's answers come as its problem, or ApiError): is
  // the server still there (offline mode)?
  queryCache: new QueryCache({
    onError: (error) => error instanceof Error && !(error instanceof ApiError) && void checkReachable(),
  }),
});

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.background, card: colors.background, text: colors.text },
};

/**
 * From iOS 26 a swipe to the right anywhere goes back, also one that drags the seek bar: in the player only from the
 * left edge (the way out while it loads).
 */
const player = { animation: 'fade', orientation: 'landscape', fullScreenGestureEnabled: false } as const;

export default function RootLayout() {
  const { loaded, server, token, localNetworkIntro } = useSession();

  useEffect(() => {
    watchNetwork();
    loadSession()
      .finally(() => SplashScreen.hideAsync())
      .then(() => {
        startDownloads();
        startWatchSync();
        return refreshServer();
      });
    // Back to the front: the server may have been updated meanwhile (what it can do, the app it needs).
    const sub = AppState.addEventListener('change', (next) => next === 'active' && void refreshServer());
    // The server answers again: what was watched or marked meanwhile goes to it, then the pages that couldn't load
    // try again (showing it).
    const stop = watchReachable(() => void sendWatchQueue().finally(() => queryClient.invalidateQueries()));
    return () => {
      sub.remove();
      stop();
    };
  }, []);

  const oldApp = appTooOld(server, Constants.expoConfig?.version ?? '0');

  const signedIn = !!server && !!token && !oldApp;

  if (!loaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={theme}>
          <StatusBar style="light" />
          {/* Portrait everywhere but the player; each screen says so, so leaving the player always comes back upright. */}
          <Sidebar enabled={signedIn}>
            <View style={{ flex: 1 }}>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.background },
                  orientation: 'portrait_up',
                }}>
                <Stack.Protected guard={!server && localNetworkIntro}>
                  <Stack.Screen name="local-network" />
                </Stack.Protected>
                <Stack.Protected guard={!server && !localNetworkIntro}>
                  <Stack.Screen name="connect" />
                </Stack.Protected>
                <Stack.Protected guard={!!server && oldApp}>
                  <Stack.Screen name="update-app" />
                </Stack.Protected>
                <Stack.Protected guard={!!server && !token && !oldApp}>
                  <Stack.Screen name="sign-in" />
                </Stack.Protected>
                <Stack.Protected guard={signedIn}>
                  <Stack.Screen name="(main)" />
                  <Stack.Screen name="search" options={{ animation: 'fade' }} />
                  <Stack.Screen name="items/[id]" />
                  <Stack.Screen name="people/[id]" />
                  <Stack.Screen name="collections/[id]" />
                  <Stack.Screen name="channels/[id]" />
                  <Stack.Screen name="albums/[id]" />
                  <Stack.Screen name="artists/[id]" />
                  <Stack.Screen name="now-playing" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="account" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="link" />
                  <Stack.Screen name="play/[id]" options={player} />
                  <Stack.Screen name="disc/[id]" options={player} />
                  <Stack.Screen name="live/[id]" options={player} />
                </Stack.Protected>
              </Stack>
            </View>
            <MiniPlayer signedIn={signedIn} />
          </Sidebar>
          {signedIn && <DeviceNotices />}
          {signedIn && <TaskTap />}
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
