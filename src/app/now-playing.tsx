import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChannelLogo } from '@/components/live/channel-logo';
import { Cover } from '@/components/music/cover';
import { artistsOf } from '@/components/music/track-row';
import { useMusicFavorite } from '@/components/music/use-music';
import { SeekBar } from '@/components/player/seek-bar';
import { useStationFavorite } from '@/components/radio/use-radio';
import { ErrorText, Muted } from '@/components/ui';
import {
  cycleRepeat,
  jumpTo,
  nextSong,
  playingTrack,
  previousSong,
  removeFromQueue,
  seekMusic,
  type Station,
  stopRadio,
  toggleAudio,
  toggleShuffle,
  type Track,
  useAudio,
  usePosition,
} from '@/lib/audio';
import { clock } from '@/lib/format';
import { colors, space, text } from '@/theme';

type IconName = keyof typeof Ionicons.glyphMap;

/** The song or station that plays, full screen. */
export default function NowPlaying() {
  const state = useAudio();
  const { width, height } = useWindowDimensions();
  const [queue, setQueue] = useState(false);
  const track = playingTrack(state);
  const station = state.mode === 'radio' ? state.station : null;
  const nothing = !track && !station;
  useEffect(() => {
    if (nothing && router.canGoBack()) router.back();
  }, [nothing]);
  if (nothing) return null;
  const size = Math.min(width - space.xl * 2, height * 0.42);

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <View style={styles.head}>
        <IconButton icon="chevron-down" label="Close" onPress={() => router.back()} />
        <View style={styles.grow} />
        {track && <IconButton icon="list" label="Queue" on={queue} onPress={() => setQueue(!queue)} />}
      </View>
      {track && queue ? (
        <Queue />
      ) : (
        <View style={styles.picture}>
          {station ? <ChannelLogo channel={station} width={size * 0.8} /> : <Cover image={track?.cover} size={size} />}
        </View>
      )}
      {station ? <StationWords station={station} /> : track && <TrackWords track={track} />}
      {!!state.error && <ErrorText>{state.error}</ErrorText>}
      {track && <Seek key={track.id} />}
      <View style={styles.controls}>
        {track && <IconButton icon="shuffle" label="Shuffle" on={!!state.queue.original} onPress={toggleShuffle} />}
        {track && <IconButton icon="play-skip-back" label="Previous" size={30} onPress={previousSong} />}
        <Pressable
          onPress={toggleAudio}
          accessibilityRole="button"
          accessibilityLabel={state.playing ? 'Pause' : 'Play'}
          style={({ pressed }) => [styles.play, pressed && { opacity: 0.7 }]}>
          {state.loading ? (
            <ActivityIndicator color={colors.primaryText} />
          ) : (
            <Ionicons name={state.playing ? 'pause' : 'play'} size={30} color={colors.primaryText} />
          )}
        </Pressable>
        {track && <IconButton icon="play-skip-forward" label="Next" size={30} onPress={nextSong} />}
        {track && <Repeat repeat={state.queue.repeat} />}
        {station && <IconButton icon="stop" label="Stop" size={28} onPress={stopRadio} />}
      </View>
    </SafeAreaView>
  );
}

function TrackWords({ track }: { track: Track }) {
  const favorite = useMusicFavorite();
  const artist = track.artists[0];
  return (
    <View style={styles.words}>
      <View style={styles.grow}>
        <Pressable onPress={() => router.replace(`/albums/${track.albumId}`)}>
          <Text style={styles.title} numberOfLines={1}>
            {track.title}
          </Text>
        </Pressable>
        <Pressable onPress={() => artist && router.replace(`/artists/${artist.id}`)} hitSlop={{ bottom: 8 }}>
          <Text style={styles.sub} numberOfLines={1}>
            {artistsOf(track)}
          </Text>
        </Pressable>
      </View>
      <Heart on={track.isFavorite} onPress={() => favorite(track)} />
    </View>
  );
}

function StationWords({ station }: { station: Station }) {
  const { nowText } = useAudio();
  const favorite = useStationFavorite();
  return (
    <View style={styles.words}>
      <View style={styles.grow}>
        <Text style={styles.title} numberOfLines={1}>
          {station.name}
        </Text>
        <Text style={styles.sub} numberOfLines={2}>
          {nowText ?? station.where ?? station.group ?? ' '}
        </Text>
      </View>
      <Heart on={station.favorite} onPress={() => favorite(station)} />
    </View>
  );
}

function Seek() {
  const { position, duration } = usePosition();
  const [drag, setDrag] = useState<number | null>(null);
  const at = drag ?? position;
  return (
    <View style={styles.seek}>
      <SeekBar
        duration={duration}
        position={at}
        chapters={[]}
        tip={null}
        onScrub={setDrag}
        onSeek={(time) => {
          setDrag(null);
          seekMusic(time);
        }}
      />
      <View style={styles.times}>
        <Muted>{clock(at)}</Muted>
        <Muted>{clock(duration)}</Muted>
      </View>
    </View>
  );
}

const QUEUE_ROW = 52;

/** The queue, from the song that plays on. */
function Queue() {
  const { queue } = useAudio();
  return (
    <FlatList
      style={styles.queue}
      data={queue.entries.slice(Math.max(0, queue.index))}
      keyExtractor={(e) => String(e.key)}
      getItemLayout={(_, index) => ({ length: QUEUE_ROW, offset: QUEUE_ROW * index, index })}
      renderItem={({ item, index }) => {
        const current = index === 0;
        return (
          <Pressable
            onPress={() => !current && jumpTo(item.key)}
            style={({ pressed }) => [styles.entry, pressed && { opacity: 0.6 }]}>
            <Cover image={item.track.cover} size={36} />
            <View style={styles.grow}>
              <Text style={[styles.name, current && { color: colors.accent }]} numberOfLines={1}>
                {item.track.title}
              </Text>
              <Muted lines={1}>{artistsOf(item.track)}</Muted>
            </View>
            {!current && <IconButton icon="close" label={`Remove ${item.track.title}`} size={18} onPress={() => removeFromQueue(item.key)} />}
          </Pressable>
        );
      }}
    />
  );
}

function Repeat({ repeat }: { repeat: 'off' | 'all' | 'one' }) {
  return (
    <View>
      <IconButton icon="repeat" label={`Repeat ${repeat}`} on={repeat !== 'off'} onPress={cycleRepeat} />
      {repeat === 'one' && (
        <Text style={styles.one} pointerEvents="none">
          1
        </Text>
      )}
    </View>
  );
}

function Heart({ on, onPress }: { on: boolean; onPress: () => void }) {
  return <IconButton icon={on ? 'heart' : 'heart-outline'} label="Favourite" on={on} onPress={onPress} />;
}

function IconButton({ icon, label, onPress, on, size = 24 }: { icon: IconName; label: string; onPress: () => void; on?: boolean; size?: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={on == null ? undefined : { selected: on }}
      style={({ pressed }) => [styles.icon, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={size} color={on ? colors.accent : colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background, gap: space.lg, paddingBottom: space.lg },
  head: { flexDirection: 'row', paddingHorizontal: space.md, paddingTop: space.sm },
  grow: { flex: 1 },
  picture: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  words: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.xl, paddingRight: space.lg },
  title: { color: colors.text, fontSize: text.heading, fontWeight: '700' },
  sub: { color: colors.textMuted, fontSize: text.body, marginTop: 2 },
  seek: { paddingHorizontal: space.xl },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', paddingHorizontal: space.lg },
  play: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  one: { position: 'absolute', right: 6, top: 6, color: colors.accent, fontSize: 10, fontWeight: '700' },
  queue: { flex: 1 },
  entry: { height: QUEUE_ROW, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.xl, paddingRight: space.md },
  name: { color: colors.text, fontSize: text.body },
});
