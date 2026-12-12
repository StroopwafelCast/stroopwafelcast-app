import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Muted } from '@/components/ui';
import type { DownloadQuality } from '@/lib/download-quality';
import { formatBytes } from '@/lib/download-quality';
import { allowNotifications, notificationsAllowed } from '@/lib/downloads';
import { colors, controlHeight, radius, space, text } from '@/theme';

/** A choice and its size: exact (the file as it is), about (the server's prediction) or up to (the bitrate cap). */
export type QualityOption = { quality: DownloadQuality; label: string; bytes: number | null; size: 'exact' | 'about' | 'upTo' };

const PREFIX = { exact: '', about: 'about ', upTo: 'up to ' } as const;

/**
 * Picks the quality of a download (an item, a season, a series): the choices, the one to start on selected, and
 * Download. The pick is remembered as the ceiling by whoever opened it.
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
  onDownload: (quality: DownloadQuality) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState(initial);
  const notifications = useNotificationsAllowed();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: space.lg + insets.bottom }]}>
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
          onPress={() => onDownload(picked)}
        />
        {notifications.allowed === false && (
          <Pressable onPress={notifications.allow} hitSlop={8} accessibilityRole="button">
            <Text style={styles.hint}>Allow notifications to keep downloads going in the background</Text>
          </Pressable>
        )}
      </View>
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
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  hint: { color: colors.accent, fontSize: text.small, textAlign: 'center' },
  sheet: {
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
