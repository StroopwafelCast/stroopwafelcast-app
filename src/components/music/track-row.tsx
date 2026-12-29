import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Cover } from '@/components/music/cover';
import { useMusicFavorite } from '@/components/music/use-music';
import { Sheet, SheetAction } from '@/components/sheet';
import { Muted } from '@/components/ui';
import { playTracksNext, queueTracks, type Track } from '@/lib/audio';
import { clock, ticksToSeconds } from '@/lib/format';
import { colors, space, text } from '@/theme';

export const TRACK_HEIGHT = 56;

export const artistsOf = (track: Track) => track.artists.map((a) => a.name).join(', ');

/** A song in a list: with its number on its album's page, with the cover elsewhere. A tap plays the list from here. */
export const TrackRow = memo(function TrackRow({
  track,
  index,
  numbered,
  current,
  onPlay,
  onMenu,
}: {
  track: Track;
  index: number;
  numbered?: boolean;
  current: boolean;
  onPlay: (index: number) => void;
  onMenu: (track: Track) => void;
}) {
  return (
    <Pressable
      onPress={() => onPlay(index)}
      onLongPress={() => onMenu(track)}
      disabled={track.isMissing}
      accessibilityLabel={`Play ${track.title}`}
      style={({ pressed }) => [styles.row, (pressed || track.isMissing) && styles.dimmed]}>
      {numbered ? (
        <Text style={[styles.number, current && styles.current]}>{track.trackNumber ?? '–'}</Text>
      ) : (
        <Cover image={track.cover} size={40} />
      )}
      <View style={styles.middle}>
        <Text style={[styles.title, current && styles.current]} numberOfLines={1}>
          {track.title}
        </Text>
        <Muted lines={1}>{artistsOf(track)}</Muted>
      </View>
      {track.isFavorite && <Ionicons name="heart" size={14} color={colors.accent} />}
      {track.durationTicks != null && <Muted>{clock(ticksToSeconds(track.durationTicks))}</Muted>}
      <Pressable onPress={() => onMenu(track)} hitSlop={8} style={styles.more} accessibilityRole="button" accessibilityLabel={`More for ${track.title}`}>
        <Ionicons name="ellipsis-vertical" size={18} color={colors.textMuted} />
      </Pressable>
    </Pressable>
  );
});

/** What can be done with a song: `open` it with one, and put `menu` in the page. */
export function useTrackMenu() {
  const [track, setTrack] = useState<Track | null>(null);
  return { open: setTrack, menu: track && <TrackMenu track={track} onClose={() => setTrack(null)} /> };
}

function TrackMenu({ track, onClose }: { track: Track; onClose: () => void }) {
  const favorite = useMusicFavorite();
  const artist = track.artists[0];
  return (
    <Sheet onClose={onClose}>
      {(close) => {
        const act = (run: () => void) => () => void close().then(run);
        return (
          <View>
            <View style={styles.head}>
              <Cover image={track.cover} size={40} />
              <View style={styles.middle}>
                <Text style={styles.title} numberOfLines={1}>
                  {track.title}
                </Text>
                <Muted lines={1}>{artistsOf(track)}</Muted>
              </View>
            </View>
            <SheetAction icon="play-skip-forward-outline" label="Play next" onPress={act(() => playTracksNext([track]))} />
            <SheetAction icon="list-outline" label="Add to queue" onPress={act(() => queueTracks([track]))} />
            <SheetAction
              icon={track.isFavorite ? 'heart' : 'heart-outline'}
              label={track.isFavorite ? 'Remove from favourites' : 'Add to favourites'}
              onPress={act(() => favorite(track))}
            />
            <SheetAction icon="disc-outline" label="Go to album" onPress={act(() => router.push(`/albums/${track.albumId}`))} />
            {artist && <SheetAction icon="person-outline" label="Go to artist" onPress={act(() => router.push(`/artists/${artist.id}`))} />}
          </View>
        );
      }}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { height: TRACK_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.md },
  dimmed: { opacity: 0.6 },
  number: { width: 24, color: colors.textMuted, fontSize: text.body, textAlign: 'center', fontVariant: ['tabular-nums'] },
  middle: { flex: 1, gap: 2 },
  title: { color: colors.text, fontSize: text.body },
  current: { color: colors.accent },
  more: { width: 28, height: 40, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.sm },
});
