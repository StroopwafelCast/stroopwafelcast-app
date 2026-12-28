import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { Row } from '@/components/cards';
import { AlbumCard } from '@/components/music/album-card';
import { Cover } from '@/components/music/cover';
import { PlayButtons } from '@/components/music/play-buttons';
import { TrackRow, useTrackMenu } from '@/components/music/track-row';
import { count, useMusicFavorite } from '@/components/music/use-music';
import { BackButton } from '@/components/top-bar';
import { Failed, Loading, Muted } from '@/components/ui';
import { playingTrack, playTracks, useAudio } from '@/lib/audio';
import { runtime } from '@/lib/format';
import { colors, controlHeight, space, text } from '@/theme';

export default function AlbumPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = $api.useQuery('get', '/api/music/albums/{id}', { params: { path: { id } } });
  const playing = playingTrack(useAudio())?.id;
  const favorite = useMusicFavorite();
  const { open, menu } = useTrackMenu();

  if (query.isPending) return <Loading />;
  if (query.isError) return <Failed error={query.error} onRetry={() => query.refetch()} />;
  const { album, tracks, moreByArtist } = query.data;
  const discs = new Set(tracks.map((t) => t.discNumber ?? 1)).size > 1;
  const facts = [album.year, count(album.trackCount, 'song'), runtime(album.durationTicks)].filter(Boolean);

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.back}>
          <BackButton />
        </View>
        <View style={styles.head}>
          <Cover image={album.cover} size={128} />
          <View style={styles.words}>
            <Text style={styles.title} numberOfLines={3}>
              {album.title}
            </Text>
            {album.artist && (
              <Pressable onPress={() => router.push(`/artists/${album.artist!.id}`)} hitSlop={6}>
                <Text style={styles.artist} numberOfLines={1}>
                  {album.artist.name}
                </Text>
              </Pressable>
            )}
            <Muted>{facts.join(' · ')}</Muted>
          </View>
        </View>
        <View style={styles.buttons}>
          <PlayButtons tracks={tracks} />
          <Pressable
            onPress={() => favorite(album)}
            style={styles.heart}
            accessibilityRole="switch"
            accessibilityState={{ checked: album.isFavorite }}
            accessibilityLabel="Favourite">
            <Ionicons name={album.isFavorite ? 'heart' : 'heart-outline'} size={24} color={album.isFavorite ? colors.accent : colors.text} />
          </Pressable>
        </View>
        <View>
          {tracks.map((track, index) => (
            <View key={track.id}>
              {discs && (index === 0 || tracks[index - 1].discNumber !== track.discNumber) && (
                <Text style={styles.disc}>Disc {track.discNumber ?? 1}</Text>
              )}
              <TrackRow
                track={track}
                index={index}
                numbered
                current={track.id === playing}
                onPlay={(at) => playTracks(tracks, at)}
                onMenu={open}
              />
            </View>
          ))}
        </View>
        <Row
          title={`More by ${album.artist?.name ?? 'this artist'}`}
          data={moreByArtist}
          keyOf={(a) => a.id}
          render={(a) => <AlbumCard album={a} year />}
        />
      </ScrollView>
      {menu}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { gap: space.lg, paddingBottom: space.xl },
  back: { paddingHorizontal: space.lg, paddingTop: space.sm },
  head: { flexDirection: 'row', gap: space.lg, paddingHorizontal: space.lg, alignItems: 'center' },
  words: { flex: 1, gap: space.xs },
  title: { color: colors.text, fontSize: text.heading, fontWeight: '700' },
  artist: { color: colors.text, fontSize: text.body, fontWeight: '500' },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  heart: { width: controlHeight, height: controlHeight, alignItems: 'center', justifyContent: 'center' },
  disc: { color: colors.textMuted, fontSize: text.small, fontWeight: '600', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
});
