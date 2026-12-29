import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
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
import { colors, controlHeight, space, text } from '@/theme';

const BIO_LINES = 3;

export default function ArtistPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = $api.useQuery('get', '/api/music/artists/{id}', { params: { path: { id } } });
  const playing = playingTrack(useAudio())?.id;
  const favorite = useMusicFavorite();
  const { open, menu } = useTrackMenu();
  const [wholeBio, setWholeBio] = useState(false);

  if (query.isPending) return <Loading />;
  if (query.isError) return <Failed error={query.error} onRetry={() => query.refetch()} />;
  const { artist, albums, appearsOn, popular, tracks, info } = query.data;
  // Nothing played yet: every song.
  const songs = popular.length ? popular : tracks;

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.back}>
          <BackButton />
        </View>
        <View style={styles.head}>
          <Cover image={artist.image} size={96} round />
          <View style={styles.words}>
            <Text style={styles.name} numberOfLines={2}>
              {artist.name}
            </Text>
            <Muted>{`${count(artist.albumCount, 'album')} · ${count(artist.trackCount, 'song')}`}</Muted>
          </View>
        </View>
        <View style={styles.buttons}>
          <PlayButtons tracks={tracks} />
          <Pressable
            onPress={() => favorite(artist)}
            style={styles.heart}
            accessibilityRole="switch"
            accessibilityState={{ checked: artist.isFavorite }}
            accessibilityLabel="Favourite">
            <Ionicons name={artist.isFavorite ? 'heart' : 'heart-outline'} size={24} color={artist.isFavorite ? colors.accent : colors.text} />
          </Pressable>
        </View>
        {!!info?.bio && (
          <Pressable onPress={() => setWholeBio(!wholeBio)}>
            <Text style={styles.bio} numberOfLines={wholeBio ? undefined : BIO_LINES}>
              {info.bio}
            </Text>
          </Pressable>
        )}
        <Row title="Albums" data={albums.filter((a) => a.type !== 'Single')} keyOf={(a) => a.id} render={(a) => <AlbumCard album={a} year />} />
        <Row title="Singles" data={albums.filter((a) => a.type === 'Single')} keyOf={(a) => a.id} render={(a) => <AlbumCard album={a} year />} />
        <Row title="Appears on" data={appearsOn} keyOf={(a) => a.id} render={(a) => <AlbumCard album={a} />} />
        {songs.length > 0 && (
          <View>
            <Text style={styles.section}>{popular.length ? 'Played most' : 'Songs'}</Text>
            {songs.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                current={track.id === playing}
                onPlay={(at) => playTracks(songs, at)}
                onMenu={open}
              />
            ))}
          </View>
        )}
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
  name: { color: colors.text, fontSize: text.heading, fontWeight: '700' },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  heart: { width: controlHeight, height: controlHeight, alignItems: 'center', justifyContent: 'center' },
  bio: { color: colors.textMuted, fontSize: text.body, lineHeight: 20, paddingHorizontal: space.lg },
  section: { color: colors.text, fontSize: text.title, fontWeight: '600', paddingHorizontal: space.lg, paddingBottom: space.xs },
});
