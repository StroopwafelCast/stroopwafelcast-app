import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChannelLogo } from '@/components/live/channel-logo';
import { Chips } from '@/components/live/chips';
import { useStationFavorite, useStations } from '@/components/radio/use-radio';
import { TopBar } from '@/components/top-bar';
import { Failed, Loading, Muted, Offline } from '@/components/ui';
import { playStation, type Station, toggleRadio, useAudio } from '@/lib/audio';
import { FAVORITES, groupsOf, inGroup } from '@/lib/live';
import { useServerReachable } from '@/lib/reachable';
import { colors, space, text } from '@/theme';

const ALL = '';
const ROW_HEIGHT = 64;

export default function Radio() {
  const stations = useStations(useIsFocused());
  const reachable = useServerReachable();
  const [picked, setPicked] = useState(ALL);
  const list = useMemo(() => stations.data ?? [], [stations.data]);
  const options = useMemo(() => {
    const groups = groupsOf(list);
    return [
      { key: ALL, label: 'All' },
      ...(list.some((s) => s.favorite) ? [{ key: FAVORITES, label: 'Favourites' }] : []),
      ...(groups.length > 1 ? groups.map((g) => ({ key: g, label: g })) : []),
    ];
  }, [list]);
  // A group that's gone (its last favourite taken away): everything.
  const group = options.some((o) => o.key === picked) ? picked : ALL;
  const shown = useMemo(() => inGroup(list, group || undefined), [list, group]);

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <TopBar title="Radio" />
      {!reachable ? (
        <Offline />
      ) : stations.isPending ? (
        <Loading />
      ) : stations.isError ? (
        <Failed error={stations.error} onRetry={() => stations.refetch()} />
      ) : (
        <>
          {options.length > 1 && <Chips options={options} selected={group} onSelect={setPicked} />}
          <FlatList
            key={group} // another group starts at its top
            data={shown}
            keyExtractor={(s) => s.id}
            getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
            refreshControl={
              <RefreshControl refreshing={false} onRefresh={() => void stations.refetch()} tintColor={colors.text} />
            }
            renderItem={({ item }) => <StationRow station={item} />}
          />
        </>
      )}
    </SafeAreaView>
  );
}

/** A station: a tap plays it, or pauses the one that plays. */
function StationRow({ station }: { station: Station }) {
  const { mode, station: chosen, playing, loading, nowText } = useAudio();
  const favorite = useStationFavorite();
  const current = mode === 'radio' && chosen?.id === station.id;
  const line = (current ? nowText : null) ?? station.nowPlaying ?? station.where ?? station.group;
  return (
    <Pressable
      onPress={() => (current ? toggleRadio() : playStation(station))}
      accessibilityLabel={`${current && playing ? 'Pause' : 'Play'} ${station.name}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <ChannelLogo channel={station} />
      <View style={styles.middle}>
        <Text style={[styles.name, current && { color: colors.accent }]} numberOfLines={1}>
          {station.name}
        </Text>
        {!!line && <Muted lines={1}>{line}</Muted>}
      </View>
      {current && loading ? (
        <ActivityIndicator color={colors.textMuted} />
      ) : (
        current && <Ionicons name={playing ? 'pause' : 'play'} size={20} color={colors.accent} />
      )}
      <Pressable
        onPress={() => favorite(station)}
        hitSlop={6}
        style={styles.heart}
        accessibilityRole="switch"
        accessibilityState={{ checked: station.favorite }}
        accessibilityLabel="Favourite">
        <Ionicons
          name={station.favorite ? 'heart' : 'heart-outline'}
          size={20}
          color={station.favorite ? colors.accent : colors.textMuted}
        />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.md },
  middle: { flex: 1, gap: 2 },
  name: { color: colors.text, fontSize: text.body, fontWeight: '500' },
  heart: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
});
