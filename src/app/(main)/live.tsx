import { useIsFocused } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChannelRow, ROW_HEIGHT } from '@/components/live/channel-row';
import { Chips } from '@/components/live/chips';
import { useChannels, useFavorite, useNow } from '@/components/live/use-live';
import { TopBar } from '@/components/top-bar';
import { Failed, Loading, Offline } from '@/components/ui';
import { FAVORITES, groupsOf, inGroup } from '@/lib/live';
import { useServerReachable } from '@/lib/reachable';
import { colors } from '@/theme';

const ALL = '';

export default function LiveTv() {
  const channels = useChannels(useIsFocused());
  const reachable = useServerReachable();
  const now = useNow();
  const favorite = useFavorite();
  const [picked, setPicked] = useState(ALL);
  const list = useMemo(() => channels.data ?? [], [channels.data]);
  const options = useMemo(() => {
    const groups = groupsOf(list);
    return [
      { key: ALL, label: 'All' },
      ...(list.some((c) => c.favorite) ? [{ key: FAVORITES, label: 'Favourites' }] : []),
      ...(groups.length > 1 ? groups.map((g) => ({ key: g, label: g })) : []),
    ];
  }, [list]);
  // A group that's gone (its last favourite taken away): everything.
  const group = options.some((o) => o.key === picked) ? picked : ALL;
  const shown = useMemo(() => inGroup(list, group || undefined), [list, group]);

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <TopBar title="Live TV" />
      {!reachable ? (
        <Offline />
      ) : channels.isPending ? (
        <Loading />
      ) : channels.isError ? (
        <Failed error={channels.error} onRetry={() => channels.refetch()} />
      ) : (
        <>
          {options.length > 1 && <Chips options={options} selected={group} onSelect={setPicked} />}
          <FlatList
            key={group} // another group starts at its top
            data={shown}
            keyExtractor={(c) => c.id}
            getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
            extraData={now}
            refreshControl={
              <RefreshControl refreshing={false} onRefresh={() => void channels.refetch()} tintColor={colors.text} />
            }
            renderItem={({ item }) => <ChannelRow channel={item} group={group || undefined} now={now} onFavorite={favorite} />}
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
});
