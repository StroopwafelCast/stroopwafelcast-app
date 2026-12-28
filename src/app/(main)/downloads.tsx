import { Ionicons } from '@expo/vector-icons';
import { Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Alert, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { manage } from '@/components/download-button';
import { TopBar } from '@/components/top-bar';
import { Muted, ProgressBar } from '@/components/ui';
import { formatBytes } from '@/lib/download-quality';
import { describe, type Download, episodeOrder, isActive } from '@/lib/download-state';
import { removeDownload, savedImage, useDownloads } from '@/lib/downloads';
import { episodeLabel } from '@/lib/format';
import { useSession } from '@/lib/session';
import { setPlayed } from '@/lib/watch-sync';
import { colors, radius, space, text } from '@/theme';
import { transfers } from '../../../modules/downloads';

type Section = { key: string; title: string | null; poster: string | null; data: Download[] };

/** Films first (newest first), then each series with its episodes in order. Nothing here asks the server. */
function sections(list: Download[]): Section[] {
  const films = list.filter((d) => !d.seriesId).sort((a, b) => b.addedAt - a.addedAt);
  const series = new Map<string, Download[]>();
  for (const d of list.filter((x) => x.seriesId)) series.set(d.seriesId!, [...(series.get(d.seriesId!) ?? []), d]);
  const out: Section[] = films.length ? [{ key: 'films', title: null, poster: null, data: films }] : [];
  for (const [id, episodes] of [...series].sort(([, a], [, b]) => (a[0].seriesTitle ?? '').localeCompare(b[0].seriesTitle ?? '')))
    out.push({
      key: id,
      title: episodes[0].seriesTitle ?? null,
      poster: episodes.map((e) => savedImage(e, 'poster')).find(Boolean) ?? null,
      data: [...episodes].sort(episodeOrder),
    });
  return out;
}

/**
 * A series' downloads at once: stops the ones under way (keeping what's done), or removes them all. "4 episodes · 2
 * downloading" says what's there.
 */
function manageSeries(title: string, episodes: Download[]) {
  const unfinished = episodes.filter((d) => d.state !== 'done');
  const removeAll = (list: Download[]) => () => list.forEach((d) => removeDownload(d.key));
  const buttons = [
    ...(unfinished.length && unfinished.length < episodes.length
      ? [{ text: 'Stop the rest', style: 'destructive' as const, onPress: removeAll(unfinished) }]
      : []),
    {
      text: unfinished.length ? 'Stop and remove all' : 'Remove all',
      style: 'destructive' as const,
      onPress: removeAll(episodes),
    },
    { text: 'Cancel', style: 'cancel' as const },
  ];
  const count = `${episodes.length} ${episodes.length === 1 ? 'episode' : 'episodes'}`;
  Alert.alert(title, unfinished.length ? `${count} · ${unfinished.length} not done` : count, buttons);
}

function play(d: Download) {
  router.push(`/play/${d.itemId}?t=${Math.floor(d.resumeAt ?? 0)}`);
}

function DownloadRow({ d }: { d: Download }) {
  const image = savedImage(d, 'image');
  const episode = d.seriesId ? [episodeLabel(d), d.title].filter(Boolean).join('. ') : d.title;
  const done = d.state === 'done';
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => (done ? play(d) : manage(d))}
        style={({ pressed }) => [styles.main, pressed && { opacity: 0.7 }]}
        accessibilityRole="button">
        <View style={[styles.image, d.seriesId ? styles.still : styles.poster]}>
          {image && <Image source={{ uri: image }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="none" />}
          {done && (
            <View style={styles.playMark}>
              <Ionicons name="play" size={14} color={colors.text} />
            </View>
          )}
        </View>
        <View style={styles.text}>
          <Text style={styles.title} numberOfLines={2}>
            {episode}
          </Text>
          <Text style={[styles.status, d.state === 'failed' && { color: colors.danger }]} numberOfLines={2}>
            {[d.quality === 'original' ? 'Original' : `${d.quality}p`, describe(d)].join(' · ')}
          </Text>
          {isActive(d) && !d.waiting && <ProgressBar value={d.progress} />}
        </View>
      </Pressable>
      {done && (
        // Works offline too: sent when the server answers again.
        <Pressable
          onPress={() => void setPlayed(d.itemId, !d.played)}
          hitSlop={4}
          style={styles.more}
          accessibilityRole="button"
          accessibilityLabel={d.played ? 'Mark unplayed' : 'Mark played'}>
          <Ionicons
            name={d.played ? 'checkmark-circle' : 'checkmark-circle-outline'}
            size={22}
            color={d.played ? colors.accent : colors.textMuted}
          />
        </Pressable>
      )}
      <Pressable onPress={() => manage(d)} hitSlop={4} style={styles.more} accessibilityLabel="More">
        <Ionicons name="ellipsis-vertical" size={18} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

export default function Downloads() {
  const { server } = useSession();
  const list = useDownloads().filter((d) => d.serverId === server?.id);
  const used = list
    .filter((d) => d.state === 'done')
    .reduce((sum, d) => sum + (d.total ?? d.bytes ?? 0) + (d.menu?.bytes ?? 0), 0);
  const free = transfers?.freeSpace() ?? null;
  const total = diskSpace();

  return (
    <SafeAreaView style={styles.page} edges={['top', 'bottom']}>
      <TopBar title="Downloads" />
      {list.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="download-outline" size={32} color={colors.textMuted} />
          <Muted>Nothing downloaded</Muted>
        </View>
      ) : (
        <SectionList
          sections={sections(list)}
          keyExtractor={(d) => d.key}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={<Storage free={free} total={total} downloads={used} />}
          renderSectionHeader={({ section }) =>
            section.title ? (
              <View style={styles.series}>
                <View style={styles.seriesPoster}>
                  {section.poster && (
                    // Saved files aren't cached: one saved again under its name (a corrected poster) shows as it is now.
                    <Image source={{ uri: section.poster }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="none" />
                  )}
                </View>
                <Text style={styles.seriesTitle} numberOfLines={2}>
                  {section.title}
                </Text>
                <Pressable
                  onPress={() => manageSeries(section.title!, section.data)}
                  hitSlop={4}
                  style={styles.more}
                  accessibilityLabel={section.data.some((d) => d.state !== 'done') ? 'Stop' : 'Remove'}>
                  <Ionicons
                    name={section.data.some((d) => d.state !== 'done') ? 'close' : 'trash-outline'}
                    size={20}
                    color={colors.textMuted}
                  />
                </Pressable>
              </View>
            ) : null
          }
          renderItem={({ item }) => <DownloadRow d={item} />}
        />
      )}
    </SafeAreaView>
  );
}

/** The phone's storage, or null when it doesn't say. */
function diskSpace(): number | null {
  try {
    return Paths.totalDiskSpace || null;
  } catch {
    return null;
  }
}

/** "232 of 256 GB free · 4.2 GB downloaded", over a bar of the space in use (the downloads' share in the accent). */
function Storage({ free, total, downloads }: { free: number | null; total: number | null; downloads: number }) {
  const line = [
    free != null ? (total ? `${formatBytes(free)} of ${formatBytes(total)} free` : `${formatBytes(free)} free`) : null,
    downloads ? `${formatBytes(downloads)} downloaded` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const share = (bytes: number) => `${Math.min(100, Math.max(0, (bytes / (total ?? 1)) * 100))}%` as const;
  return (
    <View style={styles.storage}>
      <Muted>{line}</Muted>
      {free != null && !!total && (
        <View style={styles.disk}>
          <View style={[styles.diskOther, { width: share(total - free - downloads) }]} />
          <View style={[styles.diskDownloads, { width: share(downloads) }]} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  storage: { gap: space.sm },
  disk: { height: 6, borderRadius: 3, backgroundColor: colors.muted, flexDirection: 'row', overflow: 'hidden' },
  diskOther: { backgroundColor: colors.textMuted },
  diskDownloads: { backgroundColor: colors.accent },
  page: { flex: 1, backgroundColor: colors.background },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.md },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  image: { borderRadius: radius, backgroundColor: colors.card, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  poster: { width: 56, height: 84 },
  still: { width: 112, height: 63 },
  playMark: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 4 },
  title: { color: colors.text, fontSize: text.body },
  status: { color: colors.textMuted, fontSize: text.small },
  more: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  series: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md },
  seriesPoster: { width: 40, height: 60, borderRadius: radius / 2, backgroundColor: colors.card, overflow: 'hidden' },
  seriesTitle: { flex: 1, color: colors.text, fontSize: text.title, fontWeight: '700' },
});
