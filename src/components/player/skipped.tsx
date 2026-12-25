import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, space, text } from '@/theme';

/** How far a row of taps on a side of the picture has gone, on that side. */
export function Skipped({ streak }: { streak: { side: -1 | 1; seconds: number } | null }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  if (!streak) return null;
  const back = streak.side < 0;
  return (
    <View style={[styles.skipped, back ? { left: insets.left + width / 12 } : { right: insets.right + width / 12 }]} pointerEvents="none">
      {back && <Ionicons name="play-back" size={18} color={colors.text} />}
      <Text style={styles.text}>{streak.seconds} s</Text>
      {!back && <Ionicons name="play-forward" size={18} color={colors.text} />}
    </View>
  );
}

const styles = StyleSheet.create({
  skipped: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 40,
    paddingHorizontal: space.md,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  text: { color: colors.text, fontSize: text.body, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
