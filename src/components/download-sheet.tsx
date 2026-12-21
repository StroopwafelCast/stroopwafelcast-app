import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Modal, Pressable, StyleSheet, Text, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Muted } from '@/components/ui';
import type { DownloadQuality } from '@/lib/download-quality';
import { formatBytes } from '@/lib/download-quality';
import { allowNotifications, notificationsAllowed } from '@/lib/downloads';
import { colors, controlHeight, radius, space, text } from '@/theme';

/** A choice and its size: exact (the file as it is), about (the server's prediction) or up to (the bitrate cap). */
export type QualityOption = { quality: DownloadQuality; label: string; bytes: number | null; size: 'exact' | 'about' | 'upTo' };

/** How long the sheet slides and the backdrop fades, in ms. */
const SLIDE = 150;

const PREFIX = { exact: '', about: 'about ', upTo: 'up to ' } as const;

/**
 * Picks the quality of a download (an item, a season, a series): the choices, the one to start on selected, and
 * Download. The pick is remembered as the ceiling by whoever opened it, who also closes it: `close` slides the sheet
 * away and then calls `onClose`. The modal's own slide would move the backdrop along with the sheet.
 */
export function DownloadSheet({
  title,
  detail,
  options,
  initial,
  busy,
  onDownload,
  onClose,
}: {
  title: string;
  detail?: string | null;
  options: QualityOption[];
  initial: DownloadQuality;
  busy?: boolean;
  onDownload: (quality: DownloadQuality, close: () => Promise<void>) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState(initial);
  const notifications = useNotificationsAllowed();
  const { height: windowHeight } = useWindowDimensions();
  const [height, setHeight] = useState(windowHeight);
  const shown = useAnimatedValue(0);
  const closing = useRef<Promise<void> | null>(null);

  const slide = (toValue: 0 | 1) =>
    new Promise<void>((resolve) =>
      Animated.timing(shown, { toValue, duration: SLIDE, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => resolve()),
    );
  const close = () => (closing.current ??= slide(0).then(onClose));
  const dismiss = () => {
    if (!busy) void close();
  };

  return (
    <Modal transparent animationType="none" onShow={() => void slide(1)} onRequestClose={dismiss} statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[styles.scrim, { opacity: shown }]}>
        <Pressable style={styles.fill} onPress={dismiss} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={[
          styles.sheet,
          { paddingBottom: space.lg + insets.bottom },
          { transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] },
        ]}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {!!detail && <Muted>{detail}</Muted>}
        <View style={styles.options}>
          {options.map((o) => {
            const on = o.quality === picked;
            return (
              <Pressable
                key={o.quality}
                onPress={() => setPicked(o.quality)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                style={({ pressed }) => [styles.option, pressed && { opacity: 0.7 }]}>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.accent : colors.textMuted} />
                <Text style={styles.label}>{o.label}</Text>
                {o.bytes != null && <Text style={styles.size}>{PREFIX[o.size]}{formatBytes(o.bytes)}</Text>}
              </Pressable>
            );
          })}
        </View>
        <Button
          title="Download"
          busy={busy}
          icon={<Ionicons name="download-outline" size={16} color={colors.primaryText} />}
          onPress={() => !closing.current && onDownload(picked, close)}
        />
        {notifications.allowed === false && (
          <Pressable onPress={notifications.allow} hitSlop={8} accessibilityRole="button">
            <Text style={styles.hint}>Allow notifications to keep downloads going in the background</Text>
          </Pressable>
        )}
      </Animated.View>
    </Modal>
  );
}

/** Whether downloads may show their notification (checked again on coming back from the settings), and asking. */
function useNotificationsAllowed() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    const check = () => void notificationsAllowed().then((ok) => live && setAllowed(ok));
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return { allowed, allow: () => void allowNotifications().then(setAllowed) };
}

const styles = StyleSheet.create({
  // Behind the sheet as well, so that its rounded corners show the backdrop.
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  fill: { flex: 1 },
  hint: { color: colors.accent, fontSize: text.small, textAlign: 'center' },
  sheet: {
    marginTop: 'auto',
    backgroundColor: colors.card,
    borderTopLeftRadius: radius * 2,
    borderTopRightRadius: radius * 2,
    padding: space.lg,
    gap: space.md,
  },
  title: { color: colors.text, fontSize: text.title, fontWeight: '700' },
  options: { gap: 2 },
  option: { height: controlHeight, flexDirection: 'row', alignItems: 'center', gap: space.md },
  label: { flex: 1, color: colors.text, fontSize: text.body },
  size: { color: colors.textMuted, fontSize: text.small },
});
