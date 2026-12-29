import { Image } from 'expo-image';
import { router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api, fetchClient, type ImageRef, unwrap } from '@/api/client';
import { BackButton } from '@/components/top-bar';
import { Failed, Loading, Muted } from '@/components/ui';
import { playTracks } from '@/lib/audio';
import { episodeLabel } from '@/lib/format';
import { imageSource } from '@/lib/images';
import { colors, controlHeight, radius, space, text } from '@/theme';

function useDebounced(value: string, ms: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function Hit({
  image,
  title,
  sub,
  round,
  square,
  onPress,
}: {
  image?: ImageRef | null;
  title: string;
  sub?: string | null;
  round?: boolean;
  square?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.hit, pressed && { opacity: 0.7 }]}>
      <View style={[styles.hitImage, (round || square) && { height: 40 }, round && { borderRadius: 20 }]}>
        {image && <Image source={imageSource(image, 40)} style={StyleSheet.absoluteFill} contentFit="cover" />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.hitTitle} numberOfLines={1}>
          {title}
        </Text>
        {!!sub && <Muted lines={1}>{sub}</Muted>}
      </View>
    </Pressable>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode[] }) {
  if (!children.length) return null;
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      {children}
    </View>
  );
}

async function playSong(id: string) {
  Keyboard.dismiss();
  const tracks = await unwrap(fetchClient.POST('/api/music/tracks/lookup', { body: { ids: [id] } })).catch(() => []);
  playTracks(tracks, 0);
}

export default function Search() {
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);
  const q = useDebounced(query.trim(), 250);
  const search = $api.useQuery('get', '/api/search', { params: { query: { q } } }, { enabled: q.length >= 2 });
  const open = (id: string) => router.push(`/items/${id}`);
  const data = search.data;
  // The cursor is in the box once the page is there: Android shows no keyboard for a box that isn't yet (autoFocus).
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), 100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <View style={styles.bar}>
        <BackButton />
        <TextInput
          ref={input}
          value={query}
          onChangeText={setQuery}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          placeholder="Search"
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          autoCorrect={false}
          returnKeyType="search"
          style={styles.input}
        />
        {/* An iPhone has no back button to close the keyboard with. */}
        {typing && (
          <Pressable accessibilityRole="button" onPress={Keyboard.dismiss} style={styles.done}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        )}
      </View>
      {q.length >= 2 && search.isPending ? (
        <Loading />
      ) : search.isError ? (
        <Failed error={search.error} onRetry={() => search.refetch()} />
      ) : (
        // Also there without results: a tap or a drag on it closes the keyboard.
        <ScrollView
          style={styles.results}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          {data && (
            <>
              <Group title="Films">
                {data.movies.map((h) => (
                  <Hit key={h.id} image={h.image} title={h.title} sub={h.year?.toString()} onPress={() => open(h.id)} />
                ))}
              </Group>
              <Group title="Series">
                {data.series.map((h) => (
                  <Hit key={h.id} image={h.image} title={h.title} sub={h.year?.toString()} onPress={() => open(h.id)} />
                ))}
              </Group>
              <Group title="Episodes">
                {data.episodes.map((h) => (
                  <Hit
                    key={h.id}
                    image={h.image}
                    title={h.title}
                    sub={[h.seriesTitle, episodeLabel(h)].filter(Boolean).join(' · ')}
                    onPress={() => open(h.id)}
                  />
                ))}
              </Group>
              <Group title="People">
                {data.people.map((h) => (
                  <Hit key={h.id} image={h.image} title={h.name} round onPress={() => router.push(`/people/${h.id}`)} />
                ))}
              </Group>
              <Group title="Collections">
                {data.collections.map((h) => (
                  <Hit
                    key={h.id}
                    image={h.poster}
                    title={h.name}
                    sub={`${h.count} films`}
                    onPress={() => router.push(`/collections/${h.id}`)}
                  />
                ))}
              </Group>
              <Group title="Artists">
                {data.artists.map((h) => (
                  <Hit key={h.id} image={h.image} title={h.title} round onPress={() => router.push(`/artists/${h.id}`)} />
                ))}
              </Group>
              <Group title="Albums">
                {data.albums.map((h) => (
                  <Hit key={h.id} image={h.image} title={h.title} sub={h.subtitle} square onPress={() => router.push(`/albums/${h.id}`)} />
                ))}
              </Group>
              <Group title="Songs">
                {data.tracks.map((h) => (
                  <Hit key={h.id} image={h.image} title={h.title} sub={h.subtitle} square onPress={() => void playSong(h.id)} />
                ))}
              </Group>
              {!data.movies.length &&
                !data.series.length &&
                !data.episodes.length &&
                !data.people.length &&
                !data.collections.length &&
                !data.artists.length &&
                !data.albums.length &&
                !data.tracks.length && <Muted>Nothing found</Muted>}
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', padding: space.lg, gap: space.sm },
  input: {
    flex: 1,
    height: controlHeight + 4,
    borderRadius: radius,
    backgroundColor: colors.card,
    color: colors.text,
    fontSize: text.body,
    paddingHorizontal: space.md,
  },
  done: { height: controlHeight, justifyContent: 'center', paddingHorizontal: space.sm },
  doneText: { color: colors.accent, fontSize: text.body, fontWeight: '600' },
  results: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.lg },
  group: { gap: space.sm },
  groupTitle: { color: colors.textMuted, fontSize: text.small, fontWeight: '600', textTransform: 'uppercase' },
  hit: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hitImage: { width: 40, height: 56, borderRadius: 4, backgroundColor: colors.card, overflow: 'hidden' },
  hitTitle: { color: colors.text, fontSize: text.body },
});
