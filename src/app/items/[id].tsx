import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { $api, type ItemDetail, type ItemSummary, type Schemas, serverHeaders, serverUrl } from '@/api/client';
import { Row, ThumbCard, TitleCard } from '@/components/cards';
import { DownloadMark, GroupDownload, ItemDownload, useCanDownload } from '@/components/download-button';
import { BackButton } from '@/components/top-bar';
import { Button, EdgeProgress, Failed, Loading, Muted, ProgressBar } from '@/components/ui';
import { useFeature } from '@/lib/features';
import { clock, episodeLabel, runtime, ticksToSeconds } from '@/lib/format';
import { imageSource } from '@/lib/images';
import { colors, radius, space, text } from '@/theme';

/** Plays an item, from where it was left unless `fromStart`. */
function play(item: { id: string; positionTicks?: number | null }, fromStart = false) {
  const t = !fromStart && item.positionTicks ? Math.floor(ticksToSeconds(item.positionTicks)) : 0;
  router.push(`/play/${item.id}?t=${t}`);
}

function Toggle({ on, icon, offIcon, label, onPress }: {
  on: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  offIcon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={styles.toggle} accessibilityLabel={label} accessibilityState={{ checked: on }}>
      <Ionicons name={on ? icon : offIcon} size={22} color={on ? colors.accent : colors.text} />
      <Text style={styles.toggleText}>{label}</Text>
    </Pressable>
  );
}

function Episode({ episode }: { episode: ItemSummary }) {
  return (
    <Pressable onPress={() => router.push(`/items/${episode.id}`)} style={({ pressed }) => [styles.episode, pressed && { opacity: 0.7 }]}>
      <View style={styles.still}>
        {episode.primary && <Image source={imageSource(episode.primary, 140)} style={StyleSheet.absoluteFill} contentFit="cover" />}
        {episode.played && (
          <View style={styles.playedMark}>
            <Ionicons name="checkmark" size={11} color={colors.primaryText} />
          </View>
        )}
        <EdgeProgress value={episode.progress} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.episodeTitle} numberOfLines={2}>
          {[episodeLabel({ episodeNumber: episode.episodeNumber, episodeNumberEnd: episode.episodeNumberEnd }), episode.title]
            .filter(Boolean)
            .join('. ')}
        </Text>
        <View style={styles.episodeFacts}>
          <Muted>{runtime(episode.runtimeTicks)}</Muted>
          <DownloadMark itemId={episode.id} />
        </View>
        {!!episode.overview && <Muted lines={2}>{episode.overview}</Muted>}
      </View>
    </Pressable>
  );
}

function Seasons({ item, canDownload }: { item: ItemDetail; canDownload: boolean }) {
  const seasons = item.seasons ?? [];
  const nextSeason = item.playNext?.seasonNumber;
  const [chosen, setChosen] = useState(() => seasons.findIndex((s) => s.number === nextSeason));
  const season = seasons[chosen >= 0 ? chosen : 0];
  if (!season) return null;
  return (
    <View style={{ gap: space.md }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.seasonRow}>
        {seasons.map((s, i) => (
          <Pressable key={s.id} onPress={() => setChosen(i)} style={[styles.seasonChip, s.id === season.id && styles.seasonChipOn]}>
            <Text style={[styles.seasonText, s.id === season.id && styles.seasonTextOn]}>{s.title}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {canDownload && (
        <GroupDownload title={`${item.title} · ${season.title}`} episodes={season.episodes} label="Download season" />
      )}
      <View style={styles.episodes}>
        {season.episodes.map((episode) => (
          <Episode key={episode.id} episode={episode} />
        ))}
      </View>
    </View>
  );
}

export default function ItemPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const query = $api.useQuery('get', '/api/items/{id}', { params: { path: { id } } });
  const canDownload = useCanDownload();
  const userData = $api.useMutation('put', '/api/items/{id}/user-data', {
    onSuccess: () => queryClient.invalidateQueries(),
  });

  if (query.isPending) return <Loading />;
  if (query.isError) return <Failed error={query.error} onRetry={() => query.refetch()} />;
  const item = query.data;
  const isSeries = item.kind === 'Series';
  const playable = item.kind === 'Movie' || item.kind === 'Episode' || item.kind === 'Extra';
  const target = isSeries ? item.playNext : playable ? item : null;
  // A resume point counts whether it was watched before or not (watching it again keeps both).
  const resumable = !!target && !!target.positionTicks;
  const backdrop = item.backdrop ?? item.primary;

  const set = (body: { played?: boolean | null; isFavorite?: boolean | null }) =>
    userData.mutate({ params: { path: { id: item.id } }, body: { played: null, isFavorite: null, ...body } });

  const facts = [
    item.kind === 'Episode' ? episodeLabel(item) : null,
    item.year?.toString(),
    !isSeries ? runtime(item.runtimeTicks) : null,
    item.officialRating,
    item.communityRating ? `★ ${item.communityRating.toFixed(1)}` : null,
  ].filter(Boolean);

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl + insets.bottom }}>
        {/* 16:9, but never more than 45 % of the screen's height: the title and Play stay in view. */}
        <View style={{ width, height: Math.min((width * 9) / 16, height * 0.45), backgroundColor: colors.card }}>
          {backdrop && <Image source={imageSource(backdrop, width)} style={StyleSheet.absoluteFill} contentFit="cover" />}
          <View style={[styles.back, { top: insets.top + space.sm }]}>
            <BackButton />
          </View>
        </View>
        <View style={styles.body}>
          {item.seriesTitle && item.seriesId && (
            <Pressable onPress={() => router.push(`/items/${item.seriesId}`)}>
              <Text style={styles.series}>{item.seriesTitle}</Text>
            </Pressable>
          )}
          <Text style={styles.title}>{item.title}</Text>
          {!!facts.length && <Muted>{facts.join(' · ')}</Muted>}
          {!!item.genres.length && <Muted>{item.genres.join(', ')}</Muted>}

          {target && (
            <View style={{ gap: space.sm }}>
              <Button
                title={
                  isSeries && target !== item
                    ? `${resumable ? 'Resume' : 'Play'} ${episodeLabel(target) ?? ''}`.trim()
                    : resumable
                      ? 'Resume'
                      : 'Play'
                }
                icon={<Ionicons name="play" size={16} color={colors.primaryText} />}
                onPress={() => play(target)}
              />
              {resumable && target.progress != null && <ProgressBar value={target.progress} />}
              {resumable && <Button title="From the start" variant="secondary" onPress={() => play(target, true)} />}
            </View>
          )}

          <View style={styles.toggles}>
            <Toggle on={item.played} icon="checkmark-circle" offIcon="checkmark-circle-outline" label="Played" onPress={() => set({ played: !item.played })} />
            {item.kind !== 'Season' && item.kind !== 'Extra' && (
              <Toggle on={item.isFavorite} icon="heart" offIcon="heart-outline" label="Favourite" onPress={() => set({ isFavorite: !item.isFavorite })} />
            )}
            {canDownload && (item.kind === 'Movie' || item.kind === 'Episode') && <ItemDownload item={item} />}
          </View>

          {canDownload && isSeries && (
            <View style={{ marginHorizontal: -space.lg }}>
              <GroupDownload
                title={item.title}
                episodes={(item.seasons ?? []).flatMap((season) => season.episodes)}
                label="Download series"
              />
            </View>
          )}
          {!!item.tagline && <Text style={styles.tagline}>{item.tagline}</Text>}
          {!!item.overview && <Text style={styles.overview}>{item.overview}</Text>}
          {item.collections.map((c) => (
            <Pressable key={c.id} onPress={() => router.push(`/collections/${c.id}`)} style={styles.link}>
              <Ionicons name="albums-outline" size={16} color={colors.textMuted} />
              <Text style={styles.linkText}>{c.name}</Text>
            </Pressable>
          ))}
        </View>

        {isSeries && <Seasons item={item} canDownload={canDownload} />}

        <View style={{ marginTop: space.xl, gap: space.xl }}>
          <Row
            title="Cast"
            data={item.cast}
            keyOf={(c) => `${c.personId}-${c.role ?? ''}`}
            render={(c) => (
              <Pressable onPress={() => router.push(`/people/${c.personId}`)} style={styles.person}>
                <View style={styles.face}>
                  {c.image && <Image source={imageSource(c.image, 72)} style={StyleSheet.absoluteFill} contentFit="cover" />}
                </View>
                <Text style={styles.personName} numberOfLines={2}>{c.name}</Text>
                {!!c.role && <Muted lines={1}>{c.role}</Muted>}
              </Pressable>
            )}
          />
          <Extras item={item} />
        </View>
      </ScrollView>
    </View>
  );
}

type Extra = { kind: 'item'; item: ItemSummary } | ({ kind: 'disc' } & Schemas['DiscExtraResponse']);

/**
 * The item's extras, and for a film on a disc the disc's other videos ("Title 3"): like any extra, they play from the
 * start and keep no resume point. Older servers list only a DVD's, without pictures (the film's backdrop then).
 */
function Extras({ item }: { item: ItemDetail }) {
  const pictures = useFeature('disc-extras');
  const disc = item.files.find((f) => (f.disc || (pictures && f.container === 'bluray')) && !f.isMissing);
  const titles = $api.useQuery(
    'get',
    '/api/discs/{fileId}/extras',
    { params: { path: { fileId: disc?.id ?? '' } } },
    { enabled: !!disc, staleTime: Infinity, retry: false },
  );
  const data: Extra[] = [
    ...item.extras.map((e) => ({ kind: 'item' as const, item: e })),
    ...(disc ? (titles.data ?? []) : []).map((t) => ({ kind: 'disc' as const, ...t })),
  ];
  return (
    <Row
      title="Extras"
      data={data}
      keyOf={(e) => (e.kind === 'item' ? e.item.id : `disc-${e.title}`)}
      render={(e) =>
        e.kind === 'item' ? (
          <ThumbCard item={e.item} onPress={() => play(e.item, true)} width={180} />
        ) : (
          <TitleCard
            title={`Title ${e.number}`}
            sub={clock(e.duration)}
            image={item.backdrop}
            source={pictures ? { uri: serverUrl(e.picture), headers: serverHeaders(), cacheKey: e.picture } : undefined}
            width={180}
            onPress={() => router.push({ pathname: '/play/[id]', params: { id: item.id, title: e.title, file: disc?.id } })}
          />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  back: { position: 'absolute', left: space.lg },
  body: { padding: space.lg, gap: space.md },
  series: { color: colors.textMuted, fontSize: text.body, fontWeight: '600' },
  title: { color: colors.text, fontSize: text.heading, fontWeight: '700' },
  toggles: { flexDirection: 'row', gap: space.xl },
  toggle: { alignItems: 'center', gap: 2 },
  toggleText: { color: colors.textMuted, fontSize: 11 },
  tagline: { color: colors.text, fontSize: text.body, fontStyle: 'italic' },
  overview: { color: colors.text, fontSize: text.body, lineHeight: 20 },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  linkText: { color: colors.text, fontSize: text.body },
  seasonRow: { paddingHorizontal: space.lg, gap: space.sm },
  seasonChip: { height: 32, borderRadius: 16, paddingHorizontal: space.md, backgroundColor: colors.muted, justifyContent: 'center' },
  seasonChipOn: { backgroundColor: colors.primary },
  seasonText: { color: colors.text, fontSize: text.small, fontWeight: '600' },
  seasonTextOn: { color: colors.primaryText },
  episodes: { paddingHorizontal: space.lg, gap: space.md },
  episode: { flexDirection: 'row', gap: space.md },
  still: { width: 140, height: 79, borderRadius: radius, backgroundColor: colors.card, overflow: 'hidden' },
  playedMark: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  episodeTitle: { color: colors.text, fontSize: text.body },
  episodeFacts: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  person: { width: 84, gap: 2 },
  face: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.card, overflow: 'hidden', marginBottom: 2 },
  personName: { color: colors.text, fontSize: text.small },
});
