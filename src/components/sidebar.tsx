import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { type Href, router, usePathname, useSegments } from 'expo-router';
import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { $api, type LibraryType } from '@/api/client';
import { useChannels } from '@/components/live/use-live';
import { ServerIcon } from '@/components/server-icon';
import { downloadsAvailable } from '@/lib/downloads';
import { userImageSource } from '@/lib/images';
import { serverName, useSession } from '@/lib/session';
import { colors, radius, space, text } from '@/theme';

/** How long the sidebar slides, in ms. */
const SLIDE = 150;
/** A swipe opens it from this far off the left edge: Android's own back gesture takes the first 24 or so. */
const EDGE = 60;
/** A flick this fast (points a second) opens or closes it, however far it went. */
const FLICK = 500;

let open = false;
const listeners = new Set<() => void>();

function setOpen(next: boolean) {
  if (next === open) return;
  open = next;
  if (next) Keyboard.dismiss();
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const openSidebar = () => setOpen(true);

/** The app's pages with the sidebar over them. It opens on the pages it lists, not on those opened from them. */
export function Sidebar({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const shown = useSyncExternalStore(subscribe, () => open);
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(300, windowWidth * 0.8);
  const main = useSegments()[0] === '(main)' && enabled;
  /** 0 is closed, 1 is open. */
  const progress = useSharedValue(0);
  const from = useSharedValue(0);

  useEffect(() => {
    progress.set(withTiming(shown ? 1 : 0, { duration: SLIDE, easing: Easing.out(Easing.quad) }));
  }, [shown, progress]);

  // Another page came up (a tapped notice, signing out): the sidebar isn't over it.
  useEffect(() => {
    if (!main) setOpen(false);
  }, [main]);

  useEffect(() => {
    if (!shown) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [shown]);

  const pan = usePanGesture({
    enabled: main,
    hitSlop: shown ? undefined : { left: 0, width: EDGE },
    activeOffsetX: shown ? [-10, 10_000] : [-10_000, 10],
    failOffsetY: [-15, 15],
    onActivate: () => {
      'worklet';
      from.set(progress.get());
    },
    onUpdate: (e) => {
      'worklet';
      progress.set(Math.min(1, Math.max(0, from.get() + e.translationX / width)));
    },
    onDeactivate: (e) => {
      'worklet';
      const next = Math.abs(e.velocityX) > FLICK ? e.velocityX > 0 : progress.get() > 0.5;
      // Also here: when the swipe ends where it began, nothing changes for the effect above.
      progress.set(withTiming(next ? 1 : 0, { duration: SLIDE, easing: Easing.out(Easing.quad) }));
      scheduleOnRN(setOpen, next);
    },
  });

  const panel = useAnimatedStyle(() => ({ transform: [{ translateX: (progress.get() - 1) * width }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: progress.get() }));

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.fill}>
        <View style={styles.fill} importantForAccessibility={shown ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={shown}>
          {children}
        </View>
        {enabled && (
          <>
            <Animated.View style={[styles.scrim, scrim]} pointerEvents={shown ? 'auto' : 'none'}>
              <Pressable style={styles.fill} onPress={() => setOpen(false)} accessibilityLabel="Close the menu" />
            </Animated.View>
            <Animated.View
              style={[styles.panel, { width }, panel]}
              accessibilityViewIsModal={shown}
              accessibilityElementsHidden={!shown}
              importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}>
              <Menu />
            </Animated.View>
          </>
        )}
      </View>
    </GestureDetector>
  );
}

type IconName = keyof typeof Ionicons.glyphMap;

export const LIBRARY_ICONS: Partial<Record<LibraryType, IconName>> = {
  Movies: 'film-outline',
  Shows: 'albums-outline',
  Music: 'musical-notes-outline',
};

function Menu() {
  const insets = useSafeAreaInsets();
  const { server } = useSession();
  const libraries = $api.useQuery('get', '/api/libraries');
  const navigation = $api.useQuery('get', '/api/navigation');
  const channels = useChannels();
  const me = $api.useQuery('get', '/api/auth/me');
  const avatar = me.data && userImageSource(me.data);

  return (
    <View style={[styles.fill, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.sm }]}>
      {server && (
        <View style={styles.head}>
          <ServerIcon server={server} />
          <Text style={styles.server} numberOfLines={1}>
            {serverName(server)}
          </Text>
        </View>
      )}
      <ScrollView contentContainerStyle={styles.list}>
        <Entry href="/" icon="home-outline" label="Home" />
        {libraries.data?.map((library) => {
          const icon = LIBRARY_ICONS[library.type];
          return icon && <Entry key={library.id} href={`/libraries/${library.id}`} icon={icon} label={library.name} />;
        })}
        {/* Only where this person has channels, and where there are stations. */}
        {!!channels.data?.length && <Entry href="/live" icon="tv-outline" label="Live TV" />}
        {navigation.data?.radio && <Entry href="/radio" icon="radio-outline" label="Radio" />}
        {/* What's on the phone, also from older servers and without a connection; not where downloads don't work. */}
        {downloadsAvailable && <Entry href="/downloads" icon="download-outline" label="Downloads" />}
      </ScrollView>
      <Pressable
        onPress={() => {
          setOpen(false);
          router.push('/account');
        }}
        accessibilityRole="button"
        accessibilityLabel="Account"
        style={({ pressed }) => [styles.entry, pressed && styles.pressed]}>
        {avatar ? (
          <Image source={avatar} style={styles.avatar} contentFit="cover" transition={0} />
        ) : (
          <Ionicons name="person-circle-outline" size={24} color={colors.textMuted} />
        )}
        <Text style={styles.label} numberOfLines={1}>
          {me.data?.displayName ?? 'Account'}
        </Text>
      </Pressable>
    </View>
  );
}

function Entry({ href, icon, label }: { href: Href & string; icon: IconName; label: string }) {
  const on = usePathname() === href;
  return (
    <Pressable
      onPress={() => {
        setOpen(false);
        router.navigate(href);
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [styles.entry, on && styles.on, pressed && styles.pressed]}>
      <Ionicons name={icon} size={22} color={on ? colors.accent : colors.textMuted} />
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  panel: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.md },
  server: { flex: 1, color: colors.text, fontSize: text.title, fontWeight: '700' },
  list: { paddingVertical: space.xs, gap: 2 },
  entry: {
    height: 44,
    marginHorizontal: space.sm,
    paddingHorizontal: space.sm,
    borderRadius: radius,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  on: { backgroundColor: colors.muted },
  pressed: { opacity: 0.7 },
  label: { flex: 1, color: colors.text, fontSize: text.body, fontWeight: '500' },
  avatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.muted },
});
