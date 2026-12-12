import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { fetchClient, type ImageRef, type PlaybackInfo, type Schemas, serverHeaders, serverUrl } from '@/api/client';
import { mediaCapabilities } from '../../modules/media-caps';
import { transfers } from '../../modules/downloads';
import { downloadPlan } from './download-plan';
import { defaultQuality, downloadChoices, type DownloadQuality, estimatedBytes } from './download-quality';
import { afterJob, afterTransfer, type Download, isActive, retried } from './download-state';
import { imagePath } from './images';
import { store, stored } from './preferences';
import { session } from './session';
import { secondsToTicks } from './format';

/**
 * Films and episodes on the phone (docs/downloads.md in the server, README here). The list is kept in the app's
 * documents as JSON, each download's extras (its playback info, Skip intro's segments, text subtitles, pictures) in a
 * folder of its own; the video goes through the phone's download service (modules/downloads) into its own folder. While
 * the app is open a runner moves each one along: the server's conversion, the transfer, the extras.
 */

/** Whether downloads work on this phone (the native module is Android's for now). */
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
    state = { loaded: true, list: file.exists ? (JSON.parse(file.textSync()) as Download[]) : [] };
  } catch {
    state = { loaded: true, list: [] };
  }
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

/** A text subtitle's saved WebVTT. */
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

export const mobileDataAllowed = () => stored('downloadMobileData', 'off') === 'on';

/**
 * Allows or stops downloading over mobile data. The phone's download service fixes this per transfer, so the ones not
 * finished start again with the new setting (what they had is lost; most were waiting).
 */
export function setMobileData(on: boolean) {
  store('downloadMobileData', on ? 'on' : 'off');
  for (const d of state.list)
    if (d.state === 'downloading' && d.transfer != null) {
      transfers?.cancel(d.transfer);
      update(d.key, (x) => ({ ...x, state: 'ready', transfer: null, bytes: 0 }));
    }
  void tick();
}

// ---- Adding and removing -----------------------------------------------------------------------

export type ToDownload = { info: PlaybackInfo; image?: ImageRef | null };

/**
 * Queues items at a quality: each at the choice the quality starts it on (the original when it's smaller, see
 * defaultQuality). Items already downloaded or under way are left as they are. Returns why any couldn't be.
 */
export function addDownloads(items: ToDownload[], quality: DownloadQuality): string[] {
  load();
  const server = session().server;
  if (!server || !transfers) return ['Downloads don’t work on this phone.'];
  const caps = mediaCapabilities();
  const problems: string[] = [];
  const added: Download[] = [];
  for (const { info, image } of items) {
    const key = `${server.id}:${info.itemId}`;
    if (state.list.some((d) => d.key === key)) continue;
    const q = defaultQuality(quality, downloadChoices(info));
    const plan = downloadPlan(info, caps, q);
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
      state: 'queued',
      progress: 0,
      total: q === 'original' ? null : estimatedBytes(q, info.duration),
      addedAt: Date.now(),
    };
    try {
      const folder = folderOf(d);
      folder.create({ intermediates: true, idempotent: true });
      new File(folder, 'info.json').writeSync(JSON.stringify(info));
    } catch {
      problems.push(`${info.title}: there’s no room on this phone.`);
      continue;
    }
    pictures.set(key, { image: image ?? (info.kind === 'Episode' ? null : info.poster), poster: info.kind === 'Episode' ? info.poster : null });
    added.push(d);
  }
  if (added.length) set([...state.list, ...added]);
  void tick();
  return problems;
}

/** Pictures to save once a download is done (the item's own, and its series' poster). */
const pictures = new Map<string, { image: ImageRef | null | undefined; poster: ImageRef | null | undefined }>();

/** Removes a download: stops it here and on the server, and deletes what it saved. */
export function removeDownload(key: string) {
  const d = state.list.find((x) => x.key === key);
  if (!d) return;
  if (d.transfer != null) transfers?.cancel(d.transfer);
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

// ---- Watching offline --------------------------------------------------------------------------

/**
 * Where a downloaded item was watched to: sent to the server now, or kept and sent when it's back. Returns whether the
 * server has it.
 */
export async function reportPosition(itemId: string, seconds: number, ended: boolean): Promise<boolean> {
  const sent = await fetchClient
    .POST('/api/playback/progress', { body: { itemId, positionTicks: secondsToTicks(seconds), ended } })
    .then((r) => r.response.ok)
    .catch(() => false);
  const serverId = session().server?.id;
  const d = state.list.find((x) => x.itemId === itemId && x.serverId === serverId);
  if (d) update(d.key, (x) => ({ ...x, position: sent ? null : { seconds, ended }, resumeAt: ended ? 0 : seconds }));
  return sent;
}

// ---- The runner --------------------------------------------------------------------------------

const fileName = (d: Download) => `${d.serverId}-${d.itemId}.mp4`;

/** When each conversion was last asked about (they're asked every 5 s, transfers every second). */
const lastAsked = new Map<string, number>();
let running = false;
let timer: ReturnType<typeof setInterval> | undefined;

/** Moves every download of the server in use one step along. */
async function tick() {
  if (running || !transfers) return;
  const { server, token } = session();
  if (!server || !token) return;
  running = true;
  try {
    const mine = () => state.list.filter((d) => d.serverId === server.id);
    await sendPositions(mine());
    for (const d of mine().filter((x) => x.state === 'queued' || x.state === 'preparing')) await ask(d);
    for (const d of mine().filter((x) => x.state === 'ready')) start(d);
    const moving = mine().filter((x) => x.state === 'downloading' && x.transfer != null);
    if (moving.length) {
      const found = transfers.query(moving.map((d) => d.transfer!));
      const allowMetered = mobileDataAllowed();
      for (const d of moving) update(d.key, (x) => afterTransfer(x, found.find((t) => t.id === d.transfer), allowMetered));
    }
    for (const d of mine().filter((x) => x.state === 'finishing')) await finish(d);
  } finally {
    running = false;
  }
}

/** Asks the server for the conversion (again, when it lost it), or about it. A file as it is needs none. */
async function ask(d: Download) {
  if (d.plan.kind === 'file') {
    update(d.key, (x) => ({ ...x, state: 'ready' }));
    return;
  }
  if (d.state === 'preparing' && Date.now() - (lastAsked.get(d.key) ?? 0) < 5000) return;
  lastAsked.set(d.key, Date.now());
  if (d.job && d.state === 'preparing') {
    const { data, response } = await fetchClient
      .GET('/api/downloads/{download}', { params: { path: { download: d.job } } })
      .catch(() => ({ data: undefined, response: undefined }));
    if (response?.ok && data) update(d.key, (x) => afterJob(x, data));
    else if (response?.status === 404) update(d.key, (x) => afterJob(x, null));
    return; // offline or another error: ask again later
  }
  const { data, error, response } = await fetchClient
    .POST('/api/files/{id}/downloads', {
      params: { path: { id: d.fileId } },
      body: { height: d.plan.height, aacTracks: d.plan.aacTracks },
    })
    .catch(() => ({ data: undefined, error: undefined, response: undefined }));
  if (response?.ok && data) update(d.key, (x) => afterJob(x, data));
  else if (response && response.status >= 400 && response.status < 500)
    update(d.key, (x) => ({ ...x, state: 'failed', message: (error as { title?: string } | undefined)?.title ?? 'The server refused it.' }));
}

/** Hands the file to the phone's download service, when there's room for it. */
function start(d: Download) {
  if (!transfers) return;
  if (d.total && transfers.freeSpace() < d.total + 200_000_000) {
    update(d.key, (x) => ({ ...x, state: 'failed', message: 'Not enough space on this phone.' }));
    return;
  }
  const path = d.plan.kind === 'file' ? `/api/files/${d.fileId}/stream` : `/api/downloads/${d.job}/file`;
  try {
    const id = transfers.enqueue({
      url: serverUrl(path),
      headers: serverHeaders(),
      fileName: fileName(d),
      title: d.seriesTitle ? `${d.seriesTitle} · ${d.title}` : d.title,
      allowMetered: mobileDataAllowed(),
    });
    update(d.key, (x) => ({ ...x, state: 'downloading', transfer: id, progress: 0, bytes: 0, waiting: null }));
  } catch (e) {
    update(d.key, (x) => ({ ...x, state: 'failed', message: e instanceof Error ? e.message : 'The download couldn’t start.' }));
  }
}

/** The video is in: move it into place, save the extras, and let the server drop its copy. */
async function finish(d: Download) {
  if (!transfers) return;
  let path = d.path;
  if (!path) {
    try {
      path = transfers.finish(d.transfer!, fileName(d));
    } catch (e) {
      update(d.key, (x) => ({ ...x, state: 'failed', transfer: null, message: e instanceof Error ? e.message : 'The download was lost.' }));
      return;
    }
    update(d.key, (x) => ({ ...x, path, transfer: null }));
  }
  const folder = folderOf(d);
  const info = savedInfo(d);
  const subtitles: Record<string, string> = {};
  const saveFrom = async (serverPath: string, name: string) => {
    try {
      const file = new File(folder, name);
      if (file.exists) file.delete();
      await File.downloadFileAsync(serverUrl(serverPath), file, { headers: serverHeaders() });
      return true;
    } catch {
      return false;
    }
  };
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
  const segments = await fetchClient
    .GET('/api/files/{id}/segments', { params: { path: { id: d.fileId } } })
    .catch(() => undefined);
  if (segments?.data) new File(folder, 'segments.json').writeSync(JSON.stringify(segments.data));
  const wanted = pictures.get(d.key) ?? {
    image: info?.kind === 'Episode' ? null : info?.poster,
    poster: info?.kind === 'Episode' ? info?.poster : null,
  };
  if (wanted.image) await saveFrom(imagePath(wanted.image, 342), 'image.jpg');
  if (wanted.poster) await saveFrom(imagePath(wanted.poster, 342), 'poster.jpg');
  pictures.delete(d.key);
  if (d.job) await fetchClient.DELETE('/api/downloads/{download}', { params: { path: { download: d.job } } }).catch(() => undefined);
  update(d.key, (x) => ({ ...x, state: 'done', progress: 1, job: null, subtitles, waiting: null, message: null }));
}

/** Positions watched offline, now that the server may answer. */
async function sendPositions(list: Download[]) {
  for (const d of list.filter((x) => x.position)) {
    const { seconds, ended } = d.position!;
    if (!(await reportPosition(d.itemId, seconds, ended))) return; // still offline
  }
}

/**
 * Starts the runner (the root layout, once): every second while the app is in front and something moves, and at once
 * when it comes back to the front. The phone's download service goes on without it.
 */
export function startDownloads() {
  load();
  if (!transfers || timer) return;
  timer = setInterval(() => {
    if (AppState.currentState === 'active' && state.list.some((d) => isActive(d) || d.position)) void tick();
  }, 1000);
  AppState.addEventListener('change', (next) => next === 'active' && void tick());
  void tick();
}
