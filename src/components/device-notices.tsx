import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { useFeature } from '@/lib/features';
import { useServerReachable } from '@/lib/reachable';
import { deviceIcon } from '@/lib/sign-in-code';
import { colors, radius, space, text } from '@/theme';

/** The player fills the screen, and the page of a device is where a notice leads. */
const QUIET = /^\/(play|disc|link)(\/|$)/;

/**
 * "A device wants to connect", over the top of the page, while a device on this network shows a sign-in code (the
 * server's docs/sign-in-with-a-code.md). It opens that device, to sign it in or deny it.
 */
export function DeviceNotices() {
  const insets = useSafeAreaInsets();
  const quiet = QUIET.test(usePathname());
  const reachable = useServerReachable();
  const offered = useFeature('device-notices');
  const [active, setActive] = useState(AppState.currentState === 'active');
  // Closed or opened: such a device gets no new notice for as long as it waits.
  const [handled, setHandled] = useState<string[]>([]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => setActive(next === 'active'));
    return () => sub.remove();
  }, []);

  const enabled = offered && active && reachable && !quiet;
  const waiting = $api.useQuery('get', '/api/auth/codes', undefined, {
    enabled,
    staleTime: 0,
    retry: false,
    // Quicker while there's a notice, so it goes soon after its device.
    refetchInterval: (q) => (q.state.data?.length ? 2000 : 5000),
  });

  const devices = waiting.data ?? [];
  const still = handled.filter((code) => devices.some((d) => d.code === code));
  if (waiting.isSuccess && still.length !== handled.length) setHandled(still);

  if (!enabled || waiting.isError) return null;
  return (
    <View pointerEvents="box-none" style={[styles.stack, { top: insets.top + space.sm }]}>
      {devices
        .filter((d) => !handled.includes(d.code))
        .map((d) => (
          <View key={d.code} style={styles.notice} accessibilityRole="alert">
            <Pressable
              style={styles.open}
              accessibilityRole="button"
              onPress={() => {
                setHandled((all) => [...all, d.code]);
                router.push({ pathname: '/link', params: { code: d.code } });
              }}>
              <Ionicons name={deviceIcon(d.kind)} size={24} color={colors.text} />
              <View style={styles.words}>
                <Text style={styles.title}>A device wants to connect</Text>
                <Text style={styles.device} numberOfLines={1}>
                  {[d.device ?? 'Unknown device', d.address].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </Pressable>
            <Pressable
              style={styles.close}
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={() => setHandled((all) => [...all, d.code])}>
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { position: 'absolute', left: space.md, right: space.md, gap: space.sm },
  notice: {
    flexDirection: 'row',
    backgroundColor: colors.muted,
    borderRadius: radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingVertical: space.md },
  words: { flex: 1 },
  title: { color: colors.text, fontSize: text.body, fontWeight: '600' },
  device: { color: colors.textMuted, fontSize: text.small },
  close: { width: 48, alignItems: 'center', justifyContent: 'center' },
});
