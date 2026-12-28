import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { PosterCard } from '@/components/cards';
import { MusicLibrary } from '@/components/music/music-library';
import { TopBar } from '@/components/top-bar';
import { Failed, Loading, Muted } from '@/components/ui';
import { colors, space, text } from '@/theme';

const SORTS = [
  { key: 'title', label: 'Title' },
  { key: 'dateAdded', label: 'Added' },
  { key: 'year', label: 'Year' },
  { key: 'rating', label: 'Rating' },
  { key: 'runtime', label: 'Runtime' },
] as const;
type Sort = (typeof SORTS)[number]['key'];
type Order = 'asc' | 'desc';
type Shown = 'all' | 'unplayed' | 'played' | 'favorites';

/** As on the web: dates, years and ratings newest or best first, the rest A to Z or shortest first. */
const defaultOrder = (sort: Sort): Order => (sort === 'dateAdded' || sort === 'year' || sort === 'rating' ? 'desc' : 'asc');

function Chip({ label, on, onPress, icon }: { label: string; on: boolean; onPress: () => void; icon?: 'arrow-up' | 'arrow-down' }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
      {icon && <Ionicons name={icon} size={12} color={on ? colors.primaryText : colors.text} />}
    </Pressable>
  );
}

export default function LibraryPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const libraries = $api.useQuery('get', '/api/libraries');
  const library = libraries.data?.find((l) => l.id === id);
  // One page for every library: the key starts another one with its own sorting, at its top.
  if (library?.type === 'Music') return <MusicLibrary key={id} id={id} name={library.name} />;
  return <VideoLibrary key={id} id={id} name={library?.name ?? ''} />;
}

function VideoLibrary({ id, name }: { id: string; name: string }) {
  const { width } = useWindowDimensions();
  const [sort, setSort] = useState<Sort>('title');
  const [order, setOrder] = useState<Order>('asc');
  const [shown, setShown] = useState<Shown>('all');
  const items = $api.useQuery('get', '/api/items', { params: { query: { libraryId: id, sort, order } } });

  const columns = Math.max(3, Math.floor((width - space.lg * 2 + space.md) / (110 + space.md)));
  const cardWidth = (width - space.lg * 2 - space.md * (columns - 1)) / columns;

  const list = useMemo(
    () =>
      (items.data ?? []).filter((item) =>
        shown === 'played' ? item.played : shown === 'unplayed' ? !item.played : shown === 'favorites' ? item.isFavorite : true,
      ),
    [items.data, shown],
  );

  function chooseSort(next: Sort) {
    if (next === sort) setOrder(order === 'asc' ? 'desc' : 'asc');
    else {
      setSort(next);
      setOrder(defaultOrder(next));
    }
  }

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <TopBar title={name} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={styles.chipRow}>
        {SORTS.map((s) => (
          <Chip
            key={s.key}
            label={s.label}
            on={sort === s.key}
            icon={sort === s.key ? (order === 'asc' ? 'arrow-up' : 'arrow-down') : undefined}
            onPress={() => chooseSort(s.key)}
          />
        ))}
        <View style={styles.divider} />
        <Chip label="Unplayed" on={shown === 'unplayed'} onPress={() => setShown(shown === 'unplayed' ? 'all' : 'unplayed')} />
        <Chip label="Played" on={shown === 'played'} onPress={() => setShown(shown === 'played' ? 'all' : 'played')} />
        <Chip label="Favourites" on={shown === 'favorites'} onPress={() => setShown(shown === 'favorites' ? 'all' : 'favorites')} />
      </ScrollView>
      {items.isPending ? (
        <Loading />
      ) : items.isError ? (
        <Failed error={items.error} onRetry={() => items.refetch()} />
      ) : (
        <FlatList
          key={columns}
          data={list}
          numColumns={columns}
          keyExtractor={(item) => item.id}
          columnWrapperStyle={{ gap: space.md }}
          contentContainerStyle={styles.grid}
          renderItem={({ item }) => <PosterCard item={item} width={cardWidth} />}
          ListEmptyComponent={<Muted>Nothing here</Muted>}
          initialNumToRender={18}
          windowSize={7}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  chips: { flexGrow: 0, flexShrink: 0 },
  chipRow: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm, alignItems: 'center' },
  chip: {
    height: 32,
    borderRadius: 16,
    paddingHorizontal: space.md,
    backgroundColor: colors.muted,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.text, fontSize: text.small, fontWeight: '600' },
  chipTextOn: { color: colors.primaryText },
  divider: { width: 1, height: 20, backgroundColor: colors.border },
  grid: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.lg },
});
