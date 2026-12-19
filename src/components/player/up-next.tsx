import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { PlaybackInfo } from '@/api/client';
import { Button } from '@/components/ui';
import { episodeLabel } from '@/lib/format';
import { colors, radius, space, text } from '@/theme';

const COUNTDOWN = 10;

/** At an episode's end credits or end: the next one starts in 10 s unless cancelled; the countdown waits while `paused`. */
export function UpNext({
  next,
  paused,
  bottom,
  onPlay,
  onCancel,
}: {
  next: NonNullable<PlaybackInfo['nextEpisode']>;
  paused: boolean;
  /** How far from the bottom of the screen: over the controls. */
  bottom: number;
  onPlay: () => void;
  onCancel: () => void;
}) {
  const [left, setLeft] = useState(COUNTDOWN);
  // A new onPlay comes with every render; kept in a ref so the countdown isn't started over.
  const play = useRef(onPlay);
  useEffect(() => {
    play.current = onPlay;
  });
  useEffect(() => {
    if (left <= 0) {
      play.current();
      return;
    }
    if (paused) return;
    const timer = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [left, paused]);

  return (
    <View style={[styles.card, { bottom }]}>
      <Text style={styles.small}>Next episode in {left} s</Text>
      <Text style={styles.title} numberOfLines={1}>
        <Text style={styles.label}>{episodeLabel(next)}</Text> {next.title}
      </Text>
      <View style={styles.buttons}>
        <Button title="Play now" onPress={onPlay} />
        <Button title="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    right: space.xl,
    width: 300,
    gap: space.sm,
    padding: space.md,
    borderRadius: radius,
    backgroundColor: 'rgba(0,0,0,0.85)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  small: { color: colors.textMuted, fontSize: text.small, fontVariant: ['tabular-nums'] },
  title: { color: colors.text, fontSize: text.body, fontWeight: '600' },
  label: { color: colors.textMuted },
  buttons: { flexDirection: 'row', gap: space.sm },
});
