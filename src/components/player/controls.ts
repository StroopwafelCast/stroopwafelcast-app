import { Platform, StyleSheet } from 'react-native';

import { colors, space, text } from '@/theme';

/** The controls over a picture, of a film and of a live channel. */
export const HIDE_CONTROLS_MS = 4_000;
/** Android's home bar (its pill): hidden in the player, so it has no inset there, but its gesture still works. */
export const HOME_BAR = Platform.OS === 'android' ? 24 : 0;

export const controlStyles = StyleSheet.create({
  overlay: { backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingTop: space.lg },
  title: { color: colors.text, fontSize: text.title, fontWeight: '600', flex: 1 },
  middle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 56 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  time: { color: colors.text, fontSize: text.small, fontVariant: ['tabular-nums'], minWidth: 44, textAlign: 'center' },
});
