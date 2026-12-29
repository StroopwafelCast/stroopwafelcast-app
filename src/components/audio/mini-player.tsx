import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChannelLogo } from '@/components/live/channel-logo';
import { Cover } from '@/components/music/cover';
import { artistsOf } from '@/components/music/track-row';
import { endAudio, nextSong, playingTrack, quietAudio, stopRadio, toggleAudio, useAudio, usePosition } from '@/lib/audio';
import { colors, space, text } from '@/theme';

/** The film, disc and live players: they make their own sound. */
const PLAYERS = /^\/(play|disc|live)\/./;

/** What plays, under every page; a tap opens Now playing. */
export function MiniPlayer({ signedIn }: { signedIn: boolean }) {
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const state = useAudio();
  const watching = PLAYERS.test(path);

  useEffect(() => {
    if (watching) quietAudio();
  }, [watching]);
  useEffect(() => {
    if (!signedIn) endAudio();
  }, [signedIn]);

  const { mode, station, playing, loading, error, nowText } = state;
  const track = playingTrack(state);
  if (!mode || !signedIn || watching || path === '/now-playing' || (!track && !station)) return null;
  const radio = mode === 'radio';
  const title = radio ? station?.name : track?.title;
  const sub = error ?? (radio ? nowText : track && artistsOf(track));

  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom }]}>
      {!radio && <Progress />}
      <Pressable onPress={() => router.push('/now-playing')} style={styles.row} accessibilityLabel={`Now playing: ${title}`}>
        {radio && station ? <ChannelLogo channel={station} /> : <Cover image={track?.cover} size={40} />}
        <View style={styles.words}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {!!sub && (
            <Text style={[styles.sub, !!error && { color: colors.danger }]} numberOfLines={1}>
              {sub}
            </Text>
          )}
        </View>
        <Pressable onPress={toggleAudio} style={styles.button} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'}>
          {loading ? <ActivityIndicator color={colors.text} /> : <Ionicons name={playing ? 'pause' : 'play'} size={24} color={colors.text} />}
        </Pressable>
        <Pressable
          onPress={radio ? stopRadio : nextSong}
          style={styles.button}
          accessibilityRole="button"
          accessibilityLabel={radio ? 'Stop' : 'Next'}>
          <Ionicons name={radio ? 'close' : 'play-skip-forward'} size={22} color={colors.text} />
        </Pressable>
      </Pressable>
    </View>
  );
}

function Progress() {
  const { position, duration } = usePosition();
  return (
    <View style={styles.line}>
      <View style={[styles.done, { width: `${duration > 0 ? Math.min(1, position / duration) * 100 : 0}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  line: { position: 'absolute', top: 0, left: 0, right: 0, height: 2 },
  done: { height: 2, backgroundColor: colors.accent },
  row: { height: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.md, paddingRight: space.xs },
  words: { flex: 1, gap: 1 },
  title: { color: colors.text, fontSize: text.body, fontWeight: '500' },
  sub: { color: colors.textMuted, fontSize: text.small },
  button: { width: 44, height: 56, alignItems: 'center', justifyContent: 'center', marginLeft: -space.sm },
});
