import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchClient, type ItemDetail, type ItemSummary, type PlaybackInfo } from '@/api/client';
import { DownloadSheet, type QualityOption } from '@/components/download-sheet';
import {
  ALL_DOWNLOAD_QUALITIES,
  asDownloadQuality,
  defaultQuality,
  type DownloadQuality,
  estimatedBytes,
  groupBytes,
  type ItemSizes,
  nextCeiling,
  qualityLabel,
} from '@/lib/download-quality';
import { describe, type Download, isActive } from '@/lib/download-state';
import {
  addDownloads,
  downloadsAvailable,
  downloadSizes,
  itemChoices,
  noteWatch,
  onMobileData,
  allowMobileData,
  removeDownload,
  retryDownload,
  updateDownload,
  useDownload,
  useDownloads,
} from '@/lib/downloads';
import { useFeature } from '@/lib/features';
import { ticksToSeconds } from '@/lib/format';
import { store, stored } from '@/lib/preferences';
import { useSession } from '@/lib/session';
import { hasQueued } from '@/lib/watch-sync';
import { colors, space, text } from '@/theme';

/** Whether this phone and server download at all. */
export function useCanDownload(): boolean {
  return useFeature('downloads') && downloadsAvailable;
}

const ceiling = () => asDownloadQuality(stored('downloadQuality', 'original'));

/** Remembers a pick as the ceiling for the next download (nextCeiling: only when it isn't what the sheet started on). */
function rememberPick(picked: DownloadQuality, initial: DownloadQuality) {
  store('downloadQuality', nextCeiling(ceiling(), picked, initial));
}

async function playbackOf(id: string): Promise<PlaybackInfo | null> {
  const { data } = await fetchClient.GET('/api/items/{id}/playback', { params: { path: { id } } }).catch(() => ({ data: undefined }));
  return data ?? null;
}

/**
 * On mobile data, asks whether to download over it now or wait for Wi-Fi (the user's call, 2026-12-13: each time,
 * no setting); null when cancelled. On Wi-Fi it doesn't ask: the download waits for Wi-Fi if the phone leaves it.
 */
function askMobileData(): Promise<boolean | null> {
  if (!onMobileData()) return Promise.resolve(false);
  return new Promise((resolve) =>
    Alert.alert(
      'Download over mobile data?',
      undefined,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        { text: 'Wait for Wi-Fi', onPress: () => resolve(false) },
        { text: 'Download now', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    ),
  );
}

function showProblems(problems: string[]) {
  if (problems.length) Alert.alert('Not downloaded', problems.slice(0, 5).join('\n'));
}

/**
 * What a download's existing entry offers: remove it, retry it when it failed, update it when the server's is newer,
 * download it over mobile data when it waits for Wi-Fi.
 */
export function manage(d: Download) {
  const remove = { text: d.state === 'done' ? 'Remove' : 'Stop and remove', style: 'destructive' as const, onPress: () => removeDownload(d.key) };
  const update = {
    text: 'Update',
    onPress: async () => {
      const mobileData = await askMobileData();
      if (mobileData == null) return;
      const problem = await updateDownload(d.key, mobileData);
      if (problem) Alert.alert('Not updated', problem);
    },
  };
  const buttons =
    d.state === 'failed'
      ? [{ text: 'Retry', onPress: () => retryDownload(d.key) }, remove]
      : d.state === 'done' && d.outdated
        ? [update, remove]
        : d.waiting === 'wifi'
          ? [{ text: 'Use mobile data', onPress: () => allowMobileData(d.key) }, remove]
          : [remove];
  Alert.alert(d.title, describe(d), [...buttons, { text: 'Cancel', style: 'cancel' }]);
}

function Toggle({ icon, label, color = colors.text, busy, onPress }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  color?: string;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={styles.toggle} accessibilityRole="button" accessibilityLabel={label}>
      {busy ? <ActivityIndicator size={22} color={colors.text} /> : <Ionicons name={icon} size={22} color={color} />}
      <Text style={styles.toggleText}>{label}</Text>
    </Pressable>
  );
}

/** A film's or an episode's Download, next to Played and Favourite. */
export function ItemDownload({ item }: { item: ItemDetail }) {
  const download = useDownload(item.id);
  const done = download?.state === 'done';
  // The download's played mark and resume point follow the server's (watched or marked elsewhere), unless this phone
  // has a change of its own still on its way.
  useEffect(() => {
    if (done && !hasQueued(item.id)) noteWatch(item.id, { played: item.played, resumeAt: ticksToSeconds(item.positionTicks) });
  }, [done, item.id, item.played, item.positionTicks]);
  const [sheet, setSheet] = useState<{
    info: PlaybackInfo;
    sizes: ItemSizes | null;
    options: QualityOption[];
    initial: DownloadQuality;
  } | null>(null);
  const [opening, setOpening] = useState(false);

  async function open() {
    setOpening(true);
    const [info, sizes] = await Promise.all([playbackOf(item.id), downloadSizes([item.id])]);
    setOpening(false);
    if (!info) return Alert.alert('Not downloaded', 'The server didn’t answer.');
    const itemSizes = sizes?.get(item.id) ?? null;
    const { choices, predicted } = itemChoices(info, itemSizes);
    const size = item.files.find((f) => f.id === info.fileId)?.size ?? null;
    setSheet({
      info,
      sizes: itemSizes,
      initial: defaultQuality(ceiling(), choices),
      options: choices.map((q): QualityOption => {
        const bytes = predicted(q);
        if (bytes != null) return { quality: q, label: qualityLabel(q, info.video), bytes, size: q === 'original' && bytes === size ? 'exact' : 'about' };
        return { quality: q, label: qualityLabel(q, info.video), bytes: estimatedBytes(q, info.duration, size), size: q === 'original' ? 'exact' : 'upTo' };
      }),
    });
  }

  if (download) {
    const failed = download.state === 'failed';
    const outdated = done && !!download.outdated;
    return (
      <Toggle
        icon={outdated ? 'refresh-circle-outline' : done ? 'checkmark-done-circle' : failed ? 'alert-circle-outline' : 'arrow-down-circle-outline'}
        color={outdated ? colors.text : done ? colors.accent : failed ? colors.danger : colors.text}
        label={outdated ? 'Update' : done ? 'Downloaded' : failed ? 'Failed' : progressLabel(download)}
        onPress={() => manage(download)}
      />
    );
  }
  return (
    <>
      <Toggle icon="download-outline" label="Download" busy={opening} onPress={() => void open()} />
      {sheet && (
        <DownloadSheet
          title={item.title}
          options={sheet.options}
          initial={sheet.initial}
          onClose={() => setSheet(null)}
          onDownload={async (q, close) => {
            rememberPick(q, sheet.initial);
            await close();
            const mobileData = await askMobileData();
            if (mobileData != null) showProblems(addDownloads([{ info: sheet.info, sizes: sheet.sizes }], q, mobileData));
          }}
        />
      )}
    </>
  );
}

/** "34%" while it moves. */
function progressLabel(d: Download): string {
  if (d.state === 'downloading' && (!d.waiting || (d.waiting === 'server' && d.progress > 0))) return `${Math.floor(d.progress * 100)}%`;
  return 'Waiting';
}

/** A season's or a series' Download: every episode with a file that isn't on the phone yet, at the quality picked. */
export function GroupDownload({ title, episodes, label }: { title: string; episodes: ItemSummary[]; label: string }) {
  const { server } = useSession();
  const list = useDownloads();
  const [sheet, setSheet] = useState<{ sizes: Map<string, ItemSizes> | null } | null>(null);
  const [opening, setOpening] = useState(false);
  const [adding, setAdding] = useState(false);
  const missing = episodes.filter(
    (e) => !e.isMissing && !list.some((d) => d.itemId === e.id && d.serverId === server?.id),
  );
  const seconds = missing.reduce((sum, e) => sum + ticksToSeconds(e.runtimeTicks), 0);
  const allThere = episodes.some((e) => !e.isMissing) && missing.length === 0;
  // Every episode on its way: "Downloaded" once they're all in.
  const allDone =
    allThere &&
    episodes.every((e) => e.isMissing || list.some((d) => d.itemId === e.id && d.serverId === server?.id && d.state === 'done'));

  async function open() {
    setOpening(true);
    const sizes = await downloadSizes(missing.map((e) => e.id));
    setOpening(false);
    setSheet({ sizes });
  }

  // With the server's predictions: each episode at the choice the quality starts it on, and only the qualities that
  // convert any episode. Without: the cap's "up to" for every quality.
  const sized = sheet?.sizes ? missing.map((e) => sheet.sizes?.get(e.id)).filter((s): s is ItemSizes => !!s) : null;
  const options: QualityOption[] = sized
    ? ALL_DOWNLOAD_QUALITIES.flatMap((q): QualityOption[] => {
        const { bytes, converts } = groupBytes(sized, q);
        if (q !== 'original' && !converts) return [];
        return [{ quality: q, label: q === 'original' ? 'Original' : qualityLabel(q), bytes, size: q === 'original' ? 'exact' : 'about' }];
      })
    : ALL_DOWNLOAD_QUALITIES.map((q) => ({
        quality: q,
        label: q === 'original' ? 'Original' : qualityLabel(q),
        bytes: q === 'original' ? null : estimatedBytes(q, seconds),
        size: 'upTo' as const,
      }));
  const initial = defaultQuality(ceiling(), options.map((o) => o.quality));

  async function add(q: DownloadQuality, close: () => Promise<void>) {
    rememberPick(q, initial);
    const mobileData = await askMobileData();
    if (mobileData == null) return;
    setAdding(true);
    const items: { info: PlaybackInfo; sizes?: ItemSizes | null }[] = [];
    const problems: string[] = [];
    for (const e of missing) {
      const info = await playbackOf(e.id);
      if (info) items.push({ info, sizes: sheet?.sizes?.get(e.id) });
      else problems.push(`${e.title}: the server didn’t answer.`);
    }
    // Before the downloads start: the sheet counts the episodes that aren't on the phone yet.
    await close();
    problems.push(...addDownloads(items, q, mobileData));
    setAdding(false);
    showProblems(problems);
  }

  if (!episodes.some((e) => !e.isMissing)) return null;
  return (
    <>
      <Pressable
        onPress={() => !allThere && !opening && void open()}
        disabled={allThere}
        style={({ pressed }) => [styles.group, pressed && { opacity: 0.7 }]}
        accessibilityRole="button">
        {opening ? (
          <ActivityIndicator size={18} color={colors.text} />
        ) : (
          <Ionicons
            name={allDone ? 'checkmark-done-circle' : allThere ? 'arrow-down-circle-outline' : 'download-outline'}
            size={18}
            color={allDone ? colors.accent : colors.text}
          />
        )}
        <Text style={styles.groupText}>{allDone ? 'Downloaded' : allThere ? 'Downloading' : label}</Text>
      </Pressable>
      {sheet && (
        <DownloadSheet
          title={title}
          detail={`${missing.length} ${missing.length === 1 ? 'episode' : 'episodes'}`}
          options={options}
          initial={initial}
          busy={adding}
          onClose={() => setSheet(null)}
          onDownload={(q, close) => void add(q, close)}
        />
      )}
    </>
  );
}

/** An episode row's mark: downloaded, or how far along. */
export function DownloadMark({ itemId }: { itemId: string }) {
  const d = useDownload(itemId);
  if (!d) return null;
  if (d.state === 'done') return <Ionicons name="arrow-down-circle" size={14} color={colors.accent} accessibilityLabel="Downloaded" />;
  if (d.state === 'failed') return <Ionicons name="alert-circle-outline" size={14} color={colors.danger} accessibilityLabel="Download failed" />;
  return isActive(d) ? (
    <View style={styles.mark}>
      <Ionicons name="arrow-down-circle-outline" size={14} color={colors.textMuted} />
      <Text style={styles.markText}>{progressLabel(d)}</Text>
    </View>
  ) : null;
}

const styles = StyleSheet.create({
  toggle: { alignItems: 'center', gap: 2, minWidth: 56 },
  toggleText: { color: colors.textMuted, fontSize: 11 },
  group: { height: 40, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, alignSelf: 'flex-start' },
  groupText: { color: colors.text, fontSize: text.body },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  markText: { color: colors.textMuted, fontSize: 11 },
});
