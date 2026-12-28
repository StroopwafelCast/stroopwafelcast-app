import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { Chips } from '@/components/live/chips';
import { AlbumCard } from '@/components/music/album-card';
import { Cover } from '@/components/music/cover';
import { PlayButtons } from '@/components/music/play-buttons';
import { TRACK_HEIGHT, TrackRow, useTrackMenu } from '@/components/music/track-row';
import { count } from '@/components/music/use-music';
import { TopBar } from '@/components/top-bar';
import { Failed, Loading, Muted } from '@/components/ui';
import { playingTrack, playTracks, useAudio } from '@/lib/audio';
import { colors, space, text } from '@/theme';

const VIEWS = [
  { key: 'albums', label: 'Albums' },
  { key: 'artists', label: 'Artists' },
  { key: 'songs', label: 'Songs' },
];

type Props = { id: string; favorites: boolean };

/** A music library: its albums, artists or songs. */
export function MusicLibrary({ id, name }: { id: string; name: string }) {
  const [view, setView] = useState('albums');
  const [favorites, setFavorites] = useState(false);
  const Shown = view === 'albums' ? Albums : view === 'artists' ? Artists : Songs;
  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <TopBar title={name} />
      <View style={styles.bar}>
        <View style={styles.middle}>
          <Chips options={VIEWS} selected={view} onSelect={setView} />
        </View>
        <Pressable
          onPress={() => setFavorites(!favorites)}
          hitSlop={6}
          style={styles.heart}
          accessibilityRole="switch"
          accessibilityState={{ checked: favorites }}
          accessibilityLabel="Only favourites">
          <Ionicons name={favorites ? 'heart' : 'heart-outline'} size={20} color={favorites ? colors.accent : colors.textMuted} />
        </Pressable>
      </View>
      <Shown id={id} favorites={favorites} />
    </SafeAreaView>
  );
}

const Nothing = () => <Muted>Nothing here</Muted>;

function Albums({ id, favorites }: Props) {
  const { width } = useWindowDimensions();
  const albums = $api.useQuery('get', '/api/music/{libraryId}/albums', { params: { path: { libraryId: id } } });
  const list = useMemo(() => (albums.data ?? []).filter((a) => !favorites || a.isFavorite), [albums.data, favorites]);
  const columns = Math.max(3, Math.floor((width - space.lg * 2 + space.md) / (110 + space.md)));
  const cardWidth = (width - space.lg * 2 - space.md * (columns - 1)) / columns;
  if (albums.isPending) return <Loading />;
  if (albums.isError) return <Failed error={albums.error} onRetry={() => albums.refetch()} />;
  return (
    <FlatList
      key={columns}
      data={list}
      numColumns={columns}
      keyExtractor={(a) => a.id}
      columnWrapperStyle={{ gap: space.md }}
      contentContainerStyle={styles.grid}
      renderItem={({ item }) => <AlbumCard album={item} width={cardWidth} />}
      ListEmptyComponent={Nothing}
      initialNumToRender={18}
      windowSize={7}
    />
  );
}

function Artists({ id, favorites }: Props) {
  const artists = $api.useQuery('get', '/api/music/{libraryId}/artists', { params: { path: { libraryId: id } } });
  // Those with an album of their own, as on the web; the others are on their albums' pages.
  const list = useMemo(
    () => (artists.data ?? []).filter((a) => (favorites ? a.isFavorite : a.albumCount > 0)),
    [artists.data, favorites],
  );
  if (artists.isPending) return <Loading />;
  if (artists.isError) return <Failed error={artists.error} onRetry={() => artists.refetch()} />;
  return (
    <FlatList
      data={list}
      keyExtractor={(a) => a.id}
      contentContainerStyle={styles.list}
      renderItem={({ item }) => (
        <Pressable onPress={() => router.push(`/artists/${item.id}`)} style={({ pressed }) => [styles.artist, pressed && { opacity: 0.7 }]}>
          <Cover image={item.image} size={44} round />
          <View style={styles.middle}>
            <Text style={styles.name} numberOfLines={1}>
              {item.name}
            </Text>
            <Muted>{`${count(item.albumCount, 'album')} · ${count(item.trackCount, 'song')}`}</Muted>
          </View>
        </Pressable>
      )}
      ListEmptyComponent={Nothing}
      initialNumToRender={14}
    />
  );
}

function Songs({ id, favorites }: Props) {
  const tracks = $api.useQuery('get', '/api/music/{libraryId}/tracks', { params: { path: { libraryId: id } } });
  const list = useMemo(() => (tracks.data ?? []).filter((t) => !favorites || t.isFavorite), [tracks.data, favorites]);
  const playing = playingTrack(useAudio())?.id;
  const { open, menu } = useTrackMenu();
  if (tracks.isPending) return <Loading />;
  if (tracks.isError) return <Failed error={tracks.error} onRetry={() => tracks.refetch()} />;
  return (
    <>
      <FlatList
        data={list}
        keyExtractor={(t) => t.id}
        extraData={playing}
        ListHeaderComponent={
          <View style={styles.buttons}>
            <PlayButtons tracks={list} />
          </View>
        }
        renderItem={({ item, index }) => (
          <TrackRow track={item} index={index} current={item.id === playing} onPlay={(at) => playTracks(list, at)} onMenu={open} />
        )}
        getItemLayout={(_, index) => ({ length: TRACK_HEIGHT, offset: BUTTONS_HEIGHT + TRACK_HEIGHT * index, index })}
        ListEmptyComponent={Nothing}
        contentContainerStyle={styles.songs}
        initialNumToRender={14}
      />
      {menu}
    </>
  );
}

const BUTTONS_HEIGHT = 48;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  bar: { flexDirection: 'row' },
  heart: { height: 32, paddingHorizontal: space.lg, justifyContent: 'center' },
  grid: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xl, gap: space.lg },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xl },
  songs: { paddingBottom: space.xl },
  buttons: { height: BUTTONS_HEIGHT, paddingHorizontal: space.lg },
  artist: { height: 60, flexDirection: 'row', alignItems: 'center', gap: space.md },
  middle: { flex: 1, gap: 2 },
  name: { color: colors.text, fontSize: text.body, fontWeight: '500' },
});
