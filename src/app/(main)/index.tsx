import { router, useIsFocused } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { PosterCard, Row, ThumbCard } from '@/components/cards';
import { OnNowRow } from '@/components/live/on-now';
import { useChannels } from '@/components/live/use-live';
import { AlbumCard } from '@/components/music/album-card';
import { TopBar } from '@/components/top-bar';
import { Failed, Loading, Offline } from '@/components/ui';
import { onNow } from '@/lib/live';
import { useServerReachable } from '@/lib/reachable';
import { colors, space } from '@/theme';

export default function Home() {
  const home = $api.useQuery('get', '/api/home');
  const channels = useChannels(useIsFocused());
  const reachable = useServerReachable();

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <TopBar title="Home" />
      {!reachable ? (
        <Offline />
      ) : home.isPending ? (
        <Loading />
      ) : home.isError ? (
        <Failed error={home.error} onRetry={() => home.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={home.isRefetching} onRefresh={() => void Promise.all([home.refetch(), channels.refetch()])} tintColor={colors.text} />
          }>
          <Row
            title="Continue watching"
            data={home.data.continueWatching.filter((e) => e.item.kind !== 'Recording')}
            keyOf={(e) => e.item.id}
            render={(e) => <ThumbCard item={e.item} thumb={e.thumb} />}
          />
          <OnNowRow channels={onNow(channels.data ?? [])} />
          <Row
            title="Next up"
            data={home.data.nextUp}
            keyOf={(e) => e.item.id}
            render={(e) => <ThumbCard item={e.item} thumb={e.thumb} />}
          />
          <Row
            title="Played recently"
            data={home.data.playedRecently}
            keyOf={(album) => album.id}
            render={(album) => <AlbumCard album={album} />}
          />
          {home.data.libraries.map((library) =>
            library.type === 'Music' ? (
              <Row
                key={library.libraryId}
                title={library.name}
                data={library.albums ?? []}
                keyOf={(album) => album.id}
                render={(album) => <AlbumCard album={album} />}
                action={{ label: 'All', onPress: () => router.navigate(`/libraries/${library.libraryId}`) }}
              />
            ) : library.type === 'Movies' || library.type === 'Shows' ? (
              <Row
                key={library.libraryId}
                title={library.name}
                data={library.latest}
                keyOf={(latest) => latest.item.id}
                render={(latest) => <PosterCard item={latest.item} />}
                action={{ label: 'All', onPress: () => router.navigate(`/libraries/${library.libraryId}`) }}
              />
            ) : null,
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { gap: space.xl, paddingBottom: space.xl },
});
