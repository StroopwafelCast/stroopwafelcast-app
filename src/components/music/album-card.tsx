import { router } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { POSTER_WIDTH } from '@/components/cards';
import { Cover } from '@/components/music/cover';
import type { Album } from '@/components/music/use-music';
import { colors, space, text } from '@/theme';

/** An album's cover with its title and artist (on the artist's own page: the year). */
export function AlbumCard({ album, width = POSTER_WIDTH, year }: { album: Album; width?: number; year?: boolean }) {
  const sub = year ? album.year : album.artist?.name;
  return (
    <Pressable onPress={() => router.push(`/albums/${album.id}`)} style={({ pressed }) => [{ width }, pressed && { opacity: 0.7 }]}>
      <Cover image={album.cover} size={width} />
      <Text style={styles.title} numberOfLines={1}>
        {album.title}
      </Text>
      {!!sub && (
        <Text style={styles.sub} numberOfLines={1}>
          {sub}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: text.body, marginTop: space.xs },
  sub: { color: colors.textMuted, fontSize: text.small },
});
