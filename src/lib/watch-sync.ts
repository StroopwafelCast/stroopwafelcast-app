import { File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import { fetchClient } from '@/api/client';
import { finishedDownload, noteWatch, takeLegacyPositions } from './downloads';
import { hasFeature } from './features';
import { ticksToSeconds } from './format';
import { checkReachable } from './reachable';
import { session } from './session';
import { drain, fold, requestFor, type Sent, type WatchChange, type WatchEntry } from './watch-queue';

/**
 * Watch changes (progress, played, unplayed) reach the server now, or are kept on the phone and sent when it answers
 * again: at start, back in the front and when offline mode ends ([sendWatchQueue] from the root layout). Each carries how
 * long ago it happened, so a change made elsewhere since wins (the server's `watch-sync`). The queue is JSON in the
 * app's documents, written on each change.
 */
const FILE = 'watch-queue.json';
let queue: WatchEntry[] | null = null;

function load(): WatchEntry[] {
  if (queue) return queue;
  try {
    const file = new File(Paths.document, FILE);
    queue = file.exists ? (JSON.parse(file.textSync()) as WatchEntry[]) : [];
  } catch {
    queue = [];
  }
  return queue;
}

function save(next: WatchEntry[]) {
  queue = next;
  try {
    new File(Paths.document, FILE).writeSync(JSON.stringify(next));
  } catch {
    // Full storage: kept in memory, and written with the next change.
  }
}

/** Sends one change: a 4xx (the item is gone, it can't be marked) is refused and dropped; no answer or a 5xx is kept. */
async function send(entry: WatchEntry, withAge: boolean): Promise<Sent> {
  const request = requestFor(entry, Date.now(), withAge);
  try {
    const { response } =
      request.path === '/api/playback/progress'
        ? await fetchClient.POST('/api/playback/progress', { body: request.body })
        : await fetchClient.PUT('/api/items/{id}/user-data', { params: { path: { id: request.id } }, body: request.body });
    if (response.ok) return 'ok';
    if (response.status >= 500) return 'offline';
    console.warn(`Watch change for ${entry.itemId} refused (${response.status}), dropped`);
    return 'refused';
  } catch {
    return 'offline';
  }
}

let sending: Promise<void> | null = null;
let again = false;

/** Sends what's queued for the server in use, in order; the downloads it was about then take the server's state. */
export function sendWatchQueue(): Promise<void> {
  if (sending) {
    again = true; // something was queued meanwhile: another round after this one
    return sending;
  }
  sending = (async () => {
    const server = session().server;
    const before = load();
    if (!server || !session().token || !before.some((e) => e.serverId === server.id)) return;
    const withAge = hasFeature(server, 'watch-sync');
    const { left, answered } = await drain(before, server.id, (e) => send(e, withAge));
    // Changes queued while these were on their way go behind what's left.
    save(load().filter((e) => !before.includes(e)).reduce(fold, left));
    if (left.some((e) => e.serverId === server.id)) {
      again = false;
      void checkReachable();
    }
    await Promise.all(answered.map(refreshDownload));
  })().finally(() => {
    sending = null;
    if (again) {
      again = false;
      void sendWatchQueue();
    }
  });
  return sending;
}

/** A download's played and resume point as the server has them now (its state may have won). */
async function refreshDownload(itemId: string) {
  if (!finishedDownload(itemId)) return;
  const { data } = await fetchClient.GET('/api/items/{id}', { params: { path: { id: itemId } } }).catch(() => ({ data: undefined }));
  if (data) noteWatch(itemId, { played: data.played, resumeAt: ticksToSeconds(data.positionTicks) });
}

/**
 * A change on this phone: sent now, or queued when the server doesn't answer (offline mode then starts looking for
 * it). With changes of the item still queued, it goes behind them, so they arrive in order.
 */
async function change(itemId: string, watch: WatchChange) {
  const server = session().server;
  if (!server) return;
  const entry: WatchEntry = { serverId: server.id, itemId, at: Date.now(), change: watch };
  if (load().some((e) => e.serverId === server.id && e.itemId === itemId)) {
    save(fold(load(), entry));
    await sendWatchQueue();
    return;
  }
  if ((await send(entry, false)) === 'offline') {
    save(fold(load(), entry));
    void checkReachable();
  }
}

/** Whether a change of the item on this phone hasn't reached the server yet (what the server says is older). */
export function hasQueued(itemId: string): boolean {
  const serverId = session().server?.id;
  return load().some((e) => e.serverId === serverId && e.itemId === itemId);
}

/** Where playback is, from the player (a stream or a download): the download on the phone follows at once. */
export function reportProgress(itemId: string, seconds: number, ended: boolean): Promise<void> {
  noteWatch(itemId, ended ? { resumeAt: 0, played: true } : { resumeAt: seconds });
  return change(itemId, { progress: seconds, ended });
}

/** Played or unplayed, marked on this phone (works offline: a download's menu). The resume point goes. */
export function setPlayed(itemId: string, played: boolean): Promise<void> {
  noteWatch(itemId, { played, resumeAt: 0 });
  return change(itemId, { played });
}

/** Loads the queue (with an earlier app's unsent download positions) and sends it at start and back in the front. */
let started = false;

export function startWatchSync() {
  if (started) return;
  started = true;
  const legacy = takeLegacyPositions();
  if (legacy.length) {
    const now = Date.now();
    save(legacy.reduce((q, p) => fold(q, { serverId: p.serverId, itemId: p.itemId, at: now, change: { progress: p.seconds, ended: p.ended } }), load()));
  }
  AppState.addEventListener('change', (next) => next === 'active' && void sendWatchQueue());
  void sendWatchQueue();
}
