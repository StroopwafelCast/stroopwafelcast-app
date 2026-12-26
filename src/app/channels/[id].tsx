import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api, type GuideProgramme } from '@/api/client';
import { FavoriteButton, watchChannel } from '@/components/live/channel-row';
import { ChannelLogo } from '@/components/live/channel-logo';
import { Chips } from '@/components/live/chips';
import { useChannels, useFavorite, useNow } from '@/components/live/use-live';
import { BackButton } from '@/components/top-bar';
import { Button, Failed, Loading, Muted, ProgressBar } from '@/components/ui';
import { dayLabel, timeOf, timesOf } from '@/lib/format';
import { programmeSource } from '@/lib/images';
import { dayStart, guideDays, programmeEpisode, programmeProgress } from '@/lib/live';
import { colors, radius, space, text } from '@/theme';

/** The column of times: wider where the phone writes "10:30 PM". */
const TIME_WIDTH = timeOf(new Date(2030, 0, 1, 22, 30).toISOString()).length > 5 ? 56 : 38;

/** A channel's guide: its programmes for each day; a tap on one shows what it's about. */
export default function ChannelGuide() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const channels = useChannels(useIsFocused());
  const channel = channels.data?.find((c) => c.id === id);
  const favorite = useFavorite();
  const now = useNow();
  const [day, setDay] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const from = dayStart(now, day).toISOString();
  const to = dayStart(now, day + 1).toISOString();
  const guide = $api.useQuery('get', '/api/livetv/guide', { params: { query: { from, to } } }, { staleTime: 5 * 60_000 });
  // Today starts at what's on now.
  const programmes = useMemo(
    () => (guide.data?.programmes ?? []).filter((p) => p.channelId === id && (day > 0 || Date.parse(p.end) > now)),
    [guide.data, id, day, now],
  );
  // The days the guide has, known from the first answer on (the answer of another day is still on its way).
  const [days, setDays] = useState(1);
  const known = guide.data ? guideDays(now, guide.data.coverageEnd) : days;
  if (known !== days) setDays(known);

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.head}>
        <BackButton />
        {channel && <ChannelLogo channel={channel} width={44} />}
        <Text style={styles.name} numberOfLines={1}>
          {channel?.name}
        </Text>
        {channel && <FavoriteButton channel={channel} onPress={favorite} color={colors.text} size={24} />}
        {channel && <Button title="Watch" onPress={() => watchChannel(channel.id)} />}
      </View>
      {days > 1 && (
        <Chips
          options={Array.from({ length: days }, (_, i) => ({ key: String(i), label: dayLabel(dayStart(now, i), i) }))}
          selected={String(day)}
          onSelect={(key) => setDay(Number(key))}
        />
      )}
      {guide.isPending ? (
        <Loading />
      ) : guide.isError ? (
        <Failed error={guide.error} onRetry={() => guide.refetch()} />
      ) : (
        <FlatList
          key={day}
          data={programmes}
          keyExtractor={(p) => String(p.id)}
          extraData={open}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Muted>No programmes</Muted>
            </View>
          }
          renderItem={({ item }) => (
            <ProgrammeRow programme={item} now={now} open={open === item.id} onPress={() => setOpen(open === item.id ? null : item.id)} />
          )}
        />
      )}
    </SafeAreaView>
  );
}

function ProgrammeRow({
  programme,
  now,
  open,
  onPress,
}: {
  programme: GuideProgramme;
  now: number;
  open: boolean;
  onPress: () => void;
}) {
  const on = Date.parse(programme.start) <= now && Date.parse(programme.end) > now;
  const episode = programmeEpisode(programme);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [styles.programme, on && styles.on, pressed && { opacity: 0.7 }]}>
      <Text style={styles.time}>{timeOf(programme.start)}</Text>
      <View style={styles.what}>
        <Text style={styles.title} numberOfLines={open ? undefined : 1}>
          {programme.title}
        </Text>
        {!!episode && <Muted lines={open ? undefined : 1}>{episode}</Muted>}
        {on && <ProgressBar value={programmeProgress(programme, now)} />}
        {open && <Details programme={programme} />}
      </View>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} style={styles.chevron} />
    </Pressable>
  );
}

function Details({ programme }: { programme: GuideProgramme }) {
  const { data } = $api.useQuery(
    'get',
    '/api/livetv/programmes/{id}',
    { params: { path: { id: programme.id } } },
    { staleTime: 5 * 60_000 },
  );
  const line = [timesOf(programme), data?.year, ...(data?.categories ?? programme.categories)].filter(Boolean).join(' · ');
  return (
    <View style={styles.details}>
      <Muted>{line}</Muted>
      {data?.hasImage && (
        <Image source={programmeSource(programme.id, 280)} style={styles.image} contentFit="contain" contentPosition="left" transition={0} />
      )}
      {!!data?.description && <Text style={styles.description}>{data.description}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  name: { flex: 1, color: colors.text, fontSize: text.title, fontWeight: '600' },
  list: { paddingHorizontal: space.sm, paddingBottom: space.xl },
  empty: { alignItems: 'center', padding: space.xl },
  programme: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.sm, paddingVertical: 10, borderRadius: radius },
  on: { backgroundColor: colors.card },
  time: { color: colors.textMuted, fontSize: text.small, fontVariant: ['tabular-nums'], minWidth: TIME_WIDTH, lineHeight: 18 },
  what: { flex: 1, gap: 2 },
  title: { color: colors.text, fontSize: text.body, lineHeight: 18 },
  chevron: { marginTop: 1 },
  details: { gap: space.sm, paddingTop: space.xs },
  image: { width: '100%', maxWidth: 280, aspectRatio: 16 / 9, borderRadius: radius },
  description: { color: colors.text, fontSize: text.small, lineHeight: 18 },
});
