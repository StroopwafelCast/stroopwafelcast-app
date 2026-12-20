import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform } from 'react-native';

import { fetchClient, type ImageRef, type PlaybackInfo, type Schemas, serverHeaders, serverUrl } from '@/api/client';
import { mediaCapabilities } from '../../modules/media-caps';
import { transfers } from '../../modules/downloads';
import { menuKeys } from './disc/saved';
import { mergeUnits } from './disc/subtitles';
import { downloadPlan } from './download-plan';
import {
  defaultQuality,
  downloadChoices,
  type DownloadQuality,
  estimatedBytes,
  type ItemSizes,
  plannedBytes,
  worthChoices,
} from './download-quality';
import {
  afterJob,
  afterTransfer,
  type Download,
  isActive,
  isConverted,
  retried,
  type Sample,
  secondsLeft,
  upgraded,
} from './download-state';
import { hasFeature } from './features';
import { imagePath } from './images';
import { playableAudioCodecs } from './plan';
import { stored } from './preferences';
import { checkReachable, serverReachable } from './reachable';
import { session } from './session';
import { sheetFiles, type Trickplay } from './trickplay';

/**
 * Films and episodes on the phone (docs/downloads.md in the server, README here). The list is kept in the app's
 * documents as JSON, each download's extras (its playback info, Skip intro's segments, text subtitles, pictures, seek
 * previews) in a folder of its own; the video comes through the phone's own downloader (modules/downloads) into its own folder, a
 * server conversion while ffmpeg writes it. While the app is open a runner moves each one along: asking the server for
 * the conversion, following the transfer (one progress bar: the film on the phone), saving the extras. It also checks
 * now and then whether the server's files changed since they were downloaded (outdated).
 */

/** Whether downloads work on this phone (the native module is built in). */
export const downloadsAvailable = transfers != null;

const LIST = 'downloads.json';
const root = () => new Directory(Paths.document, 'downloads');
const folderOf = (d: Pick<Download, 'serverId' | 'itemId'>) => new Directory(root(), d.serverId, d.itemId);

type State = { loaded: boolean; list: Download[] };
let state: State = { loaded: false, list: [] };
const listeners = new Set<() => void>();

function set(list: Download[]) {
  state = { loaded: true, list };
  listeners.forEach((l) => l());
  save();
}

function update(key: string, change: (d: Download) => Download) {
  set(state.list.map((d) => (d.key === key ? change(d) : d)));
}

let saving: ReturnType<typeof setTimeout> | undefined;
function save() {
  clearTimeout(saving);
  saving = setTimeout(() => {
    try {
      new File(Paths.document, LIST).writeSync(JSON.stringify(state.list));
    } catch {
      // Full storage: the list in memory still works, and is written with the next change.
    }
  }, 300);
}

function load() {
  if (state.loaded) return;
  try {
    const file = new File(Paths.document, LIST);
    const list = file.exists ? (JSON.parse(file.textSync()) as Download[]) : [];
    // Downloads an earlier version left with Android's DownloadManager: stopped there, started over here.
    const legacy = list.filter((d) => d.transfer != null && d.state !== 'done').map((d) => d.transfer!);
    if (legacy.length) {
      try {
        transfers?.cancelLegacy(legacy);
      } catch {
        // Gone already.
      }
    }
    state = { loaded: true, list: list.map(upgraded).filter((d) => !lostVideo(d)) };
  } catch {
    state = { loaded: true, list: [] };
  }
}

/**
 * A finished download's video (a plain path). An iPhone moves the app's folder with an update, so there it's looked up
 * each time, not kept.
 */
export function videoPath(d: Download): string | null {
  if (Platform.OS === 'ios' && transfers) return d.path ? `${transfers.folder()}/${fileName(d)}` : null;
  return d.path ?? null;
}

/** An iPhone's backup has the list but not the videos: after it's put back, finished ones without theirs go. */
function lostVideo(d: Download): boolean {
  if (Platform.OS !== 'ios' || d.state !== 'done') return false;
  const path = videoPath(d);
  return !path || !new File(`file://${path}`).exists;
}

export function useDownloads(): Download[] {
  load();
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state.list,
  );
}

/** This server's download of an item, if any. */
export function useDownload(itemId: string | undefined): Download | undefined {
  const list = useDownloads();
  const serverId = session().server?.id;
  return list.find((d) => d.itemId === itemId && d.serverId === serverId);
}

/** A finished download of an item on the server in use, for the player. */
export function finishedDownload(itemId: string): Download | undefined {
  load();
  const serverId = session().server?.id;
  return state.list.find((d) => d.itemId === itemId && d.serverId === serverId && d.state === 'done' && d.path);
}

/** The playback info saved with a download (the player's tracks, chapters, subtitles). */
export function savedInfo(d: Download): PlaybackInfo | null {
  try {
    return JSON.parse(new File(folderOf(d), 'info.json').textSync()) as PlaybackInfo;
  } catch {
    return null;
  }
}

export function savedSegments(d: Download): Schemas['MediaSegmentsInfo'] | null {
  try {
    const file = new File(folderOf(d), 'segments.json');
    return file.exists ? (JSON.parse(file.textSync()) as Schemas['MediaSegmentsInfo']) : null;
  } catch {
    return null;
  }
}

/** A saved picture's file URI: `image` (the film's poster, the episode's still) or `poster` (the series'). */
export function savedImage(d: Download, name: 'image' | 'poster'): string | null {
  const file = new File(folderOf(d), `${name}.jpg`);
  return file.exists ? file.uri : null;
}

/** A download's seek previews (and where the picture is inside black bars), saved beside it: each sheet's file by its path. */
export function savedPreviews(d: Download): { info: Trickplay; files: ReadonlyMap<string, string> } | null {
  const info = readJson<Trickplay>(new File(folderOf(d), 'previews.json'));
  if (!info) return null;
  return { info, files: new Map(sheetFiles(d.fileId, info).map(({ path, name }) => [path, new File(folderOf(d), name).uri])) };
}

/** A DVD's subtitles saved beside its download: the units of one of its streams and the title's palette. */
export function savedDiscUnits(d: Download, key: string): { units: Schemas['DvdMenuOverlay'][]; palette: string[] } | null {
  const json = savedSubtitle(d, key);
  if (json == null) return null;
  try {
    return JSON.parse(json) as { units: Schemas['DvdMenuOverlay'][]; palette: string[] };
  } catch {
    return null;
  }
}

/** A file's picture subtitles saved beside a download (the app draws them), with the frame they're placed on. */
export function savedPictureUnits(
  d: Download,
  key: string,
): { units: Schemas['PictureUnit'][]; frame: { width: number; height: number }; error: null } | null {
  const json = savedSubtitle(d, key);
  if (json == null) return null;
  try {
    const saved = JSON.parse(json) as { units: Schemas['PictureUnit'][]; width: number; height: number };
    return { units: saved.units, frame: { width: saved.width, height: saved.height }, error: null };
  } catch {
    return null;
  }
}

/**
 * Every picture subtitle of a file's track, for the app to draw offline (an embedded track is read out of the file by
 * the server first, so it's asked for until it's done). Null when they couldn't be read.
 */
async function pictureUnits(fileId: string, key: string) {
  const units: Schemas['PictureUnit'][] = [];
  let offset = 0;
  for (const until = Date.now() + DISC_SUBTITLES_MS; Date.now() < until; ) {
    const { data, error } = await fetchClient
      .GET('/api/files/{id}/subtitles/{key}/pictures', { params: { path: { id: fileId, key }, query: { offset } } })
      .catch(() => ({ data: undefined, error: undefined }));
    if (error) return null;
    if (data) {
      units.push(...data.units);
      offset = data.next;
      if (data.complete) return { units: mergeUnits([], units), width: data.width, height: data.height };
      if (data.units.length > 0) continue;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return null;
}

/** Whether the server converts a DVD's film for downloading. */
const serverDownloadsDiscs = () => hasFeature(session().server, 'dvd-downloads');

/** How long a download waits for the server to read a DVD's subtitles out of the title (it reads the whole title). */
const DISC_SUBTITLES_MS = 20 * 60_000;

/**
 * A DVD's subtitles, for the app to draw offline: every unit of one stream (the server reads them out of the title, so
 * they're asked for until it's done), with the title's palette. Null when they couldn't be read.
 */
async function discUnits(fileId: string, title: string, stream: number) {
  const units: Schemas['DvdMenuOverlay'][] = [];
  let palette: string[] = [];
  let offset = 0;
  for (const until = Date.now() + DISC_SUBTITLES_MS; Date.now() < until; ) {
    const { data } = await fetchClient
      .GET('/api/discs/{fileId}/subtitles', { params: { path: { fileId }, query: { title, stream, angle: 1, from: 0, offset } } })
      .catch(() => ({ data: undefined }));
    if (data) {
      units.push(...data.units);
      palette = [...data.palette];
      offset = data.next;
      if (data.complete) return { units: mergeUnits([], units), palette };
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  return null;
}

// ---- A DVD's menus ---------------------------------------------------------------------------------

const discFolder = (d: Pick<Download, 'serverId' | 'itemId'>) => new Directory(folderOf(d), 'disc');

function readJson<T>(file: File): T | null {
  try {
    return file.exists ? (JSON.parse(file.textSync()) as T) : null;
  } catch {
    return null;
  }
}

/** A DVD's program saved with its download (its menus, titles and commands), when its menus were saved. */
export function savedDiscProgram(d: Download): Schemas['DvdProgram'] | null {
  return d.menu ? readJson(new File(discFolder(d), 'program.json')) : null;
}

/** One of a DVD's menu cells saved with its download; null for one that wasn't (another title set's). */
export function savedDiscCell(d: Download, key: string): Schemas['DvdMenuCell'] | null {
  return /^[\w-]+$/.test(key) ? readJson(new File(discFolder(d), 'cells', `${key}.json`)) : null;
}

const discAsset = (d: Download, name: string) => new File(discFolder(d), 'assets', name.replace(/[^\w.-]/g, '_'));

/** A saved menu picture, clip or music file's URI; null for one that wasn't saved. */
export function savedDiscAsset(d: Download, name: string): string | null {
  const file = discAsset(d, name);
  return file.exists ? file.uri : null;
}

/**
 * Saves a DVD's menus beside its film: the program, each menu cell (the server prepares it first) and its picture,
 * clip and music. Returns what they take up, or null when they couldn't all be saved (the film then plays without its
 * menus).
 */
async function saveDiscMenu(d: Download): Promise<number | null> {
  const folder = discFolder(d);
  try {
    if (folder.exists) folder.delete();
    new Directory(folder, 'cells').create({ intermediates: true });
    new Directory(folder, 'assets').create({ intermediates: true });
    const { data: program } = await fetchClient.GET('/api/discs/{fileId}', { params: { path: { fileId: d.fileId } } });
    if (!program) throw new Error('No program.');
    let bytes = 0;
    const write = (file: File, json: unknown) => {
      const text = JSON.stringify(json);
      file.writeSync(text);
      bytes += text.length;
    };
    write(new File(folder, 'program.json'), program);
    for (const key of menuKeys(program)) {
      if (!/^[\w-]+$/.test(key)) throw new Error('An unexpected cell.');
      const { data: cell } = await fetchClient.GET('/api/discs/{fileId}/cells/{key}', {
        params: { path: { fileId: d.fileId, key } },
      });
      if (!cell) throw new Error('A menu couldn’t be prepared.');
      for (const name of [cell.picture, cell.audio]) {
        if (!name) continue;
        const file = discAsset(d, name);
        if (file.exists) continue;
        await File.downloadFileAsync(serverUrl(`/api/discs/${d.fileId}/assets/${encodeURIComponent(name)}`), file, {
          headers: serverHeaders(),
        });
        bytes += file.size ?? 0;
      }
      write(new File(folder, 'cells', `${key}.json`), cell);
    }
    return bytes;
  } catch {
    try {
      if (folder.exists) folder.delete();
    } catch {
      // Left for the download's removal.
    }
    return null;
  }
}

/**
 * Where a DVD was left (its player's state): sent to the server now, and kept with its download, if any, for the
 * disc's page offline (sent when the server is back). Returns whether the server has it.
 */
export async function saveDiscState(itemId: string, fileId: string, discState: string): Promise<boolean> {
  const sent = await fetchClient
    .PUT('/api/discs/{fileId}/state', { params: { path: { fileId } }, body: { state: discState } })
    .then((r) => r.response.ok)
    .catch(() => false);
  const serverId = session().server?.id;
  const d = state.list.find((x) => x.itemId === itemId && x.serverId === serverId && x.fileId === fileId);
  if (d) update(d.key, (x) => ({ ...x, discState: { state: discState, sent } }));
  return sent;
}

export function savedSubtitle(d: Download, key: string): string | null {
  const name = d.subtitles?.[key];
  if (!name) return null;
  try {
    return new File(folderOf(d), name).textSync();
  } catch {
    return null;
  }
}

// ---- Mobile data -------------------------------------------------------------------------------

/** Whether the phone is on mobile data now: a download added then asks whether to use it (download-button.tsx). */
export const onMobileData = () => transfers?.onMetered() ?? false;

/** Whether a download may use mobile data: its own answer, or the setting an earlier app had for all of them. */
const mayUseMobileData = (d: Download) => d.mobileData ?? stored('downloadMobileData', 'off') === 'on';

/** Lets a download waiting for Wi-Fi go on over mobile data. */
export function allowMobileData(key: string) {
  update(key, (x) => ({ ...x, mobileData: true }));
  transfers?.setMetered(key, true);
  void tick();
}

// ---- Adding and removing -----------------------------------------------------------------------

/** What the server predicts each item's download comes to, by item id; null when it doesn't say (an older server). */
export async function downloadSizes(itemIds: string[]): Promise<Map<string, ItemSizes> | null> {
  const caps = mediaCapabilities();
  const sizes = new Map<string, ItemSizes>();
  for (let i = 0; i < itemIds.length; i += 1000) {
    const { data } = await fetchClient
      .POST('/api/downloads/sizes', {
        body: { itemIds: itemIds.slice(i, i + 1000), playableAudio: caps ? playableAudioCodecs(caps) : null },
      })
      .catch(() => ({ data: undefined }));
    if (!data) return null;
    for (const s of data) sizes.set(s.itemId, s);
  }
  return sizes;
}

/**
 * The choices worth offering for an item and what each comes to: the server's prediction where it has one (a smaller
 * size about as big as the original is left out), else the cap's "up to".
 */
export function itemChoices(info: PlaybackInfo, sizes: ItemSizes | null | undefined) {
  const caps = mediaCapabilities();
  const predicted = (q: DownloadQuality) => {
    if (!sizes || sizes.fileId !== info.fileId) return null;
    const plan = downloadPlan(info, caps, q, { discs: serverDownloadsDiscs() });
    return plan.kind === 'none' ? null : plannedBytes(plan, sizes);
  };
  return { choices: worthChoices(downloadChoices(info), predicted), predicted };
}

export type ToDownload = { info: PlaybackInfo; sizes?: ItemSizes | null };

/**
 * Queues items at a quality: each at the choice the quality starts it on (the original when it's smaller, see
 * defaultQuality), over mobile data or only on Wi-Fi. Items already downloaded or under way are left as they are.
 * Returns why any couldn't be.
 */
export function addDownloads(items: ToDownload[], quality: DownloadQuality, mobileData: boolean): string[] {
  load();
  const server = session().server;
  if (!server || !transfers) return ['Downloads don’t work on this phone.'];
  const caps = mediaCapabilities();
  const problems: string[] = [];
  const added: Download[] = [];
  for (const { info, sizes } of items) {
    const key = `${server.id}:${info.itemId}`;
    if (state.list.some((d) => d.key === key)) continue;
    const { choices, predicted } = itemChoices(info, sizes);
    const q = defaultQuality(quality, choices);
    const plan = downloadPlan(info, caps, q, { discs: serverDownloadsDiscs() });
    if (plan.kind === 'none') {
      problems.push(`${info.title}: ${plan.reason}`);
      continue;
    }
    const d: Download = {
      key,
      serverId: server.id,
      itemId: info.itemId,
      fileId: info.fileId,
      kind: info.kind,
      title: info.title,
      seriesId: info.seriesId,
      seriesTitle: info.seriesTitle,
      seasonNumber: info.seasonNumber,
      episodeNumber: info.episodeNumber,
      episodeNumberEnd: info.episodeNumberEnd,
      duration: info.duration,
      quality: q,
      plan,
      mobileData,
      state: 'queued',
      progress: 0,
      total: predicted(q) ?? (q === 'original' ? null : estimatedBytes(q, info.duration)),
      addedAt: Date.now(),
      // A server older than versions leaves it out (read as possibly missing).
      version: (info.version as string | undefined) ?? null,
    };
    try {
      const folder = folderOf(d);
      folder.create({ intermediates: true, idempotent: true });
      transfers.keepOutOfBackup?.(decodeURI(root().uri.replace(/^file:\/\//, '')));
      new File(folder, 'info.json').writeSync(JSON.stringify(info));
    } catch {
      problems.push(`${info.title}: there’s no room on this phone.`);
      continue;
    }
    added.push(d);
  }
  if (added.length) {
    set([...state.list, ...added]);
    for (const d of added) void savePictures(d);
  }
  void tick();
  return problems;
}

/** Android 13's notification permission, which the downloader's notification needs. */
const NOTIFICATIONS = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;

/**
 * Whether downloads can show their notification: always before Android 13. Without it they still go on, but the
 * phone may stop them sooner in the background.
 */
export async function notificationsAllowed(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) return true;
  return PermissionsAndroid.check(NOTIFICATIONS).catch(() => true);
}

/**
 * Asks for the permission. When Android answers without asking (refused before: some phones, Samsung's among them,
 * then say no at once) or the request fails, opens the app's notification settings, where the switch is.
 */
export async function allowNotifications(): Promise<boolean> {
  const asked = Date.now();
  const answer = await PermissionsAndroid.request(NOTIFICATIONS).catch(() => null);
  if (answer === PermissionsAndroid.RESULTS.GRANTED) return true;
  // Nobody answers a question this fast: it wasn't shown.
  if (answer === null || answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN || Date.now() - asked < 600)
    void Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
      { key: 'android.provider.extra.APP_PACKAGE', value: 'org.stroopwafelcast.app' },
    ]).catch(() => Linking.openSettings());
  return false;
}

/** Each series' poster, asked for once while the app runs. */
const seriesPosters = new Map<string, Promise<ImageRef | null | undefined>>();

/** Removes a download: stops it here and on the server, and deletes what it saved. */
export function removeDownload(key: string) {
  const d = state.list.find((x) => x.key === key);
  if (!d) return;
  transfers?.cancel(d.key);
  samples.delete(d.key);
  if (d.job) void fetchClient.DELETE('/api/downloads/{download}', { params: { path: { download: d.job } } }).catch(() => undefined);
  try {
    transfers?.delete(fileName(d));
    const folder = folderOf(d);
    if (folder.exists) folder.delete();
  } catch {
    // Already gone.
  }
  set(state.list.filter((x) => x.key !== key));
}

export function retryDownload(key: string) {
  update(key, retried);
  void tick();
}

/**
 * Downloads an outdated download again from the server's newer file, at the quality it had (over mobile data or only on
 * Wi-Fi): the old copy goes first. Returns why it couldn't, or null.
 */
export async function updateDownload(key: string, mobileData: boolean): Promise<string | null> {
  const d = state.list.find((x) => x.key === key);
  if (!d) return null;
  const { data } = await fetchClient
    .GET('/api/items/{id}/playback', { params: { path: { id: d.itemId } } })
    .catch(() => ({ data: undefined }));
  if (!data) return 'The server can’t be reached.';
  const sizes = (await downloadSizes([d.itemId]))?.get(d.itemId);
  removeDownload(key);
  return addDownloads([{ info: data, sizes }], d.quality, mobileData)[0] ?? null;
}

/**
 * Marks a download outdated or not, from a version the server gave just now (the player's playback info); none (an
 * older server) changes nothing.
 */
export function sawVersion(key: string, version: string | null | undefined) {
  const d = state.list.find((x) => x.key === key);
  if (!d?.version || version == null) return;
  const outdated = version !== d.version;
  if (!!d.outdated !== outdated) update(key, (x) => ({ ...x, outdated }));
}

// ---- Watching offline --------------------------------------------------------------------------

/**
 * Where an item's download was watched to and whether it's played, as this phone last knows it (watched or marked
 * here, or the server's): resuming and the played mark in Downloads work without the server. The changes themselves
 * reach the server through watch-sync.ts.
 */
export function noteWatch(itemId: string, change: { resumeAt?: number; played?: boolean }) {
  load();
  const serverId = session().server?.id;
  const d = state.list.find((x) => x.itemId === itemId && x.serverId === serverId);
  if (!d) return;
  const next = { ...d, ...change };
  if (next.resumeAt !== d.resumeAt || next.played !== d.played) update(d.key, () => next);
}

/** Positions an earlier app kept on its downloads, unsent: taken off them, for the watch queue. */
export function takeLegacyPositions(): { serverId: string; itemId: string; seconds: number; ended: boolean }[] {
  load();
  const kept = state.list.filter((d) => d.position);
  if (!kept.length) return [];
  set(state.list.map((d) => (d.position ? { ...d, position: null } : d)));
  return kept.map((d) => ({ serverId: d.serverId, itemId: d.itemId, ...d.position! }));
}

// ---- The runner --------------------------------------------------------------------------------

const fileName = (d: Download) => `${d.serverId}-${d.itemId}.mp4`;

/** Each moving download's recent progress, for the time left. */
const samples = new Map<string, Sample[]>();
let running = false;
let timer: ReturnType<typeof setInterval> | undefined;

/** Downloads whose pictures were looked at since the app started. */
const picturesChecked = new Set<string>();

/** Moves every download of the server in use one step along. */
async function tick() {
  if (running || !transfers) return;
  const { server, token } = session();
  if (!server || !token) return;
  running = true;
  try {
    const mine = () => state.list.filter((d) => d.serverId === server.id);
    await sendDiscStates(mine());
    // Pictures missing since an earlier start (a restart lost what to save, or there was no connection): once a start.
    for (const d of mine().filter((x) => !picturesChecked.has(x.key))) {
      picturesChecked.add(d.key);
      dropStillAsPoster(d);
      if (!savedImage(d, 'image') || (d.seriesId && !savedImage(d, 'poster'))) void savePictures(d);
    }
    const without = mine().filter(wantsPreviews);
    if (without.length) void addPreviews(without);
    for (const d of mine().filter((x) => x.state === 'queued')) await begin(d);
    const moving = mine().filter((x) => x.state === 'downloading');
    if (moving.length) {
      const found = transfers.query(moving.map((d) => d.key));
      const now = Date.now();
      for (const d of moving) {
        update(d.key, (x) => {
          const next = afterTransfer(x, found.find((t) => t.key === d.key));
          // Failed: the downloader forgets it, so Retry starts afresh.
          if (next.state === 'failed') transfers?.forget(d.key);
          if (next.state !== 'downloading' || next.waiting === 'wifi' || next.waiting === 'network') {
            samples.delete(d.key);
            return { ...next, left: null };
          }
          const list = [...(samples.get(d.key) ?? []), { at: now, progress: next.progress }].filter((s) => now - s.at <= 60_000);
          samples.set(d.key, list);
          return { ...next, left: secondsLeft(list, now) };
        });
      }
    }
    for (const d of mine().filter((x) => x.state === 'finishing')) await finish(d);
    await checkVersions(mine());
  } finally {
    running = false;
  }
}

/** Starts a download: a file as it is straight away, a conversion once the server has it (asked for again if lost). */
async function begin(d: Download) {
  if (d.plan.kind === 'file') {
    transfer(d, `/api/files/${d.fileId}/stream`);
    return;
  }
  const { data, error, response } = await fetchClient
    .POST('/api/files/{id}/downloads', {
      params: { path: { id: d.fileId } },
      body: { height: d.plan.height, aacTracks: d.plan.aacTracks },
    })
    .catch(() => ({ data: undefined, error: undefined, response: undefined }));
  if (response?.ok && data) {
    const next = afterJob(d, data);
    update(d.key, () => next);
    if (next.state === 'downloading') transfer(next, `/api/downloads/${encodeURIComponent(data.id)}/file`);
  } else if (response && response.status >= 400 && response.status < 500) {
    update(d.key, (x) => ({ ...x, state: 'failed', message: (error as { title?: string } | undefined)?.title ?? 'The server refused it.' }));
  }
  // Offline or another error: asked again on the next tick.
}

/** Hands it to the phone's downloader (which carries on with what it has of it), when there's room for it. */
function transfer(d: Download, path: string) {
  if (!transfers) return;
  // A prediction may come out a little over: room for 15% more.
  if (!d.bytes && d.total && transfers.freeSpace() < d.total * 1.15 + 200_000_000) {
    update(d.key, (x) => ({ ...x, state: 'failed', message: 'Not enough space on this phone.' }));
    return;
  }
  try {
    transfers.start({
      key: d.key,
      url: serverUrl(path),
      headers: serverHeaders(),
      fileName: fileName(d),
      title: d.seriesTitle ? `${d.seriesTitle} · ${d.title}` : d.title,
      growing: isConverted(d),
      duration: d.duration,
      metered: mayUseMobileData(d),
    });
    update(d.key, (x) => ({ ...x, state: 'downloading' }));
  } catch (e) {
    update(d.key, (x) => ({ ...x, state: 'failed', message: e instanceof Error ? e.message : 'The download couldn’t start.' }));
  }
}

/** The video is in place: save the extras, and let the server drop its copy. */
/** Saves a file from the server into a download's folder; false when it couldn't. */
async function saveInto(d: Download, serverPath: string, name: string): Promise<boolean> {
  try {
    const file = new File(folderOf(d), name);
    if (file.exists) file.delete();
    await File.downloadFileAsync(serverUrl(serverPath), file, { headers: serverHeaders() });
    return true;
  } catch {
    return false;
  }
}

/** An earlier app saved an episode's still as its series' poster too (the same file twice): that one goes. */
function dropStillAsPoster(d: Download) {
  if (!d.seriesId) return;
  try {
    const image = new File(folderOf(d), 'image.jpg');
    const poster = new File(folderOf(d), 'poster.jpg');
    if (image.exists && poster.exists && image.size === poster.size) poster.delete();
  } catch {
    // Left as it is.
  }
}

/**
 * Saves a download's pictures as soon as it's added, so the list shows them while it downloads: its own (the playback
 * info's poster: a film's poster, an episode's still) and, for an episode, its series' poster. Tried again when it
 * finishes, and once each start, when they couldn't be (no connection).
 */
async function savePictures(d: Download) {
  const info = savedInfo(d);
  if (info?.poster && !savedImage(d, 'image') && (await saveInto(d, imagePath(info.poster, 342), 'image.jpg'))) set([...state.list]);
  const seriesId = d.seriesId;
  if (!seriesId || savedImage(d, 'poster')) return;
  if (!seriesPosters.has(seriesId))
    seriesPosters.set(
      seriesId,
      fetchClient
        .GET('/api/items/{id}', { params: { path: { id: seriesId } } })
        .then((r) => r.data?.primary)
        .catch(() => undefined),
    );
  const poster = await seriesPosters.get(seriesId);
  // No answer (no connection): asked again next time.
  if (poster === undefined) seriesPosters.delete(seriesId);
  if (poster && (await saveInto(d, imagePath(poster, 342), 'poster.jpg'))) set([...state.list]);
}

/**
 * Saves a download's seek previews, once the server has made them all; they also say where the picture is inside black
 * bars. The list of them is written last, so there are only whole ones. False when the server didn't answer.
 */
async function savePreviews(d: Download): Promise<boolean> {
  try {
    const { data: info, response } = await fetchClient.GET('/api/files/{id}/trickplay', { params: { path: { id: d.fileId } } });
    if (!info) return response.status < 500;
    if (!info.count || info.count < info.total) return true;
    for (const { path, name } of sheetFiles(d.fileId, info)) if (!(await saveInto(d, path, name))) return false;
    new File(folderOf(d), 'previews.json').writeSync(JSON.stringify(info));
    return true;
  } catch {
    return false;
  }
}

/** Finished downloads whose previews were asked for since the app started. */
const previewsAsked = new Set<string>();
const wantsPreviews = (d: Download) => d.state === 'done' && !d.outdated && !previewsAsked.has(d.key) && serverReachable();

/** Previews missing (an earlier app's download, or the server wasn't done): once a start, one download after another. */
async function addPreviews(list: Download[]) {
  for (const d of list) previewsAsked.add(d.key);
  for (const d of list) {
    if (savedPreviews(d) || (await savePreviews(d))) continue;
    if (await checkReachable()) continue;
    for (const x of list) previewsAsked.delete(x.key); // asked again when the server is back
    return;
  }
}

async function finish(d: Download) {
  if (!transfers) return;
  const folder = folderOf(d);
  const info = savedInfo(d);
  const subtitles: Record<string, string> = {};
  const saveFrom = (serverPath: string, name: string) => saveInto(d, serverPath, name);
  // Text subtitles (an embedded one is extracted by the server first: asked for until it's complete).
  for (const [i, track] of (info?.subtitles ?? []).filter((t) => t.text && t.discStream == null).entries()) {
    if (!track.external) {
      for (let tries = 0; tries < 30; tries++) {
        const status = await fetchClient
          .GET('/api/files/{id}/subtitles/{key}', { params: { path: { id: d.fileId, key: track.key } } })
          .catch(() => undefined);
        if (!status?.data || status.data.state !== 'Extracting') break;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    const name = `subtitle-${i}.vtt`;
    if (await saveFrom(`/api/files/${d.fileId}/subtitles/${encodeURIComponent(track.key)}.vtt`, name)) subtitles[track.key] = name;
  }
  // Picture subtitles (PGS, DVD) the app draws, from the server's pictures.
  const pictures = hasFeature(session().server, 'picture-subtitles')
    ? (info?.subtitles ?? []).filter((t) => !t.text && t.pictures && t.discStream == null)
    : [];
  for (const [i, track] of pictures.entries()) {
    const read = await pictureUnits(d.fileId, track.key);
    if (!read) continue;
    const name = `picture-subtitles-${i}.json`;
    try {
      new File(folder, name).writeSync(JSON.stringify(read));
      subtitles[track.key] = name;
    } catch {
      // Not saved: played without them.
    }
  }
  // A DVD's own subtitles: the app draws them, from their units.
  const discTitle = info?.disc?.title;
  for (const track of discTitle ? (info?.subtitles ?? []).filter((t) => t.discStream != null) : []) {
    const read = await discUnits(d.fileId, discTitle!, track.discStream!);
    if (!read) continue;
    const name = `disc-subtitles-${track.discStream}.json`;
    try {
      new File(folder, name).writeSync(JSON.stringify(read));
      subtitles[track.key] = name;
    } catch {
      // Not saved: played without them.
    }
  }
  const menu = info?.disc ? await saveDiscMenu(d) : null;
  const segments = await fetchClient
    .GET('/api/files/{id}/segments', { params: { path: { id: d.fileId } } })
    .catch(() => undefined);
  if (segments?.data) new File(folder, 'segments.json').writeSync(JSON.stringify(segments.data));
  await savePictures(d);
  await savePreviews(d);
  if (d.job) await fetchClient.DELETE('/api/downloads/{download}', { params: { path: { download: d.job } } }).catch(() => undefined);
  try {
    transfers.forget(d.key);
  } catch {
    // Forgotten already.
  }
  samples.delete(d.key);
  update(d.key, (x) => ({
    ...x,
    state: 'done',
    progress: 1,
    job: null,
    subtitles,
    menu: menu == null ? null : { bytes: menu },
    waiting: null,
    message: null,
    left: null,
  }));
}

/** When the server's versions were last asked for. */
let versionsAsked = 0;
const VERSIONS_EVERY_MS = 60 * 60_000;

/**
 * Whether the server's files changed since they were downloaded: one question for every finished download with a
 * version, at most once an hour. A file that changed or went makes its download outdated; a server without versions
 * (an older one) answers 404 and nothing changes.
 */
async function checkVersions(list: Download[]) {
  const known = list.filter((d) => d.state === 'done' && d.version);
  if (!known.length || Date.now() - versionsAsked < VERSIONS_EVERY_MS) return;
  versionsAsked = Date.now();
  const { data, response } = await fetchClient
    .POST('/api/files/versions', { body: { ids: [...new Set(known.map((d) => d.fileId))] } })
    .catch(() => ({ data: undefined, response: undefined }));
  if (!response) versionsAsked = 0; // offline: asked again on a tick when it's back
  if (!data) return;
  const versions = new Map(data.map((v) => [v.id, v.version ?? null]));
  for (const d of known) {
    if (!versions.has(d.fileId)) continue;
    const outdated = versions.get(d.fileId) !== d.version;
    if (!!d.outdated !== outdated) update(d.key, (x) => ({ ...x, outdated }));
  }
}

/** Disc states left offline, now that the server may answer. */
async function sendDiscStates(list: Download[]) {
  for (const d of list.filter((x) => x.discState && !x.discState.sent)) {
    if (!(await saveDiscState(d.itemId, d.fileId, d.discState!.state))) return;
  }
}

/**
 * Starts the runner (the root layout, once): every second while the app is in front and something moves, and at once
 * when it comes back to the front (then the server's versions are looked at too). The phone's downloader goes on
 * without it.
 */
export function startDownloads() {
  load();
  if (!transfers || timer) return;
  timer = setInterval(() => {
    // Also until each download's pictures were looked at (the first tick may come before the sign-in is read).
    if (AppState.currentState === 'active' && state.list.some((d) => isActive(d) || (d.discState && !d.discState.sent) || !picturesChecked.has(d.key) || wantsPreviews(d))) void tick();
  }, 1000);
  AppState.addEventListener('change', (next) => next === 'active' && void tick());
  void tick();
}
