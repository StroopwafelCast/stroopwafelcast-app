import { secondsToTicks } from './format';

/**
 * Watch changes the server didn't get (watched offline, a stream whose connection dropped, played or unplayed marked on
 * a download without the server): kept in order, and sent when it answers again, each saying how long ago it
 * happened. A server with `watch-sync` ignores one when the item was watched or marked since (on the TV, say); an
 * older one takes them as they come. The pure part: the store and the sending are in watch-sync.ts.
 */
export type WatchChange = { progress: number; ended: boolean } | { played: boolean };

export type WatchEntry = {
  serverId: string;
  itemId: string;
  /** When it happened, by the phone's clock (ms). */
  at: number;
  change: WatchChange;
};

const isProgress = (c: WatchChange): c is { progress: number; ended: boolean } => 'progress' in c;

/**
 * The queue with [entry] added. Its item keeps at most a mark and the progress after it: newer progress replaces the
 * progress before it, and a mark replaces everything before it (marking clears the resume point anyway).
 */
export function fold(queue: WatchEntry[], entry: WatchEntry): WatchEntry[] {
  const same = (e: WatchEntry) => e.serverId === entry.serverId && e.itemId === entry.itemId;
  const kept = queue.filter((e) => !same(e) || (isProgress(entry.change) && !isProgress(e.change)));
  return [...kept, entry];
}

export type WatchRequest =
  | { path: '/api/playback/progress'; body: { itemId: string; positionTicks: number; ended: boolean; secondsAgo?: number } }
  | { path: '/api/items/{id}/user-data'; id: string; body: { played: boolean; isFavorite: null; secondsAgo?: number } };

/** The request for an entry, [now] (ms); with its age only for a server that has `watch-sync`. */
export function requestFor(entry: WatchEntry, now: number, withAge: boolean): WatchRequest {
  const age = withAge ? { secondsAgo: Math.max(0, Math.round((now - entry.at) / 100) / 10) } : {};
  const c = entry.change;
  return isProgress(c)
    ? { path: '/api/playback/progress', body: { itemId: entry.itemId, positionTicks: secondsToTicks(c.progress), ended: c.ended, ...age } }
    : { path: '/api/items/{id}/user-data', id: entry.itemId, body: { played: c.played, isFavorite: null, ...age } };
}

/** How sending went: the server has it, refused it (an item that's gone: dropped), or didn't answer. */
export type Sent = 'ok' | 'refused' | 'offline';

/**
 * Sends the entries of [serverId] one at a time, in order, until one gets no answer. Returns what's left (that one,
 * the ones after it, other servers') and the items the server answered for.
 */
export async function drain(
  queue: WatchEntry[],
  serverId: string,
  send: (entry: WatchEntry) => Promise<Sent>,
): Promise<{ left: WatchEntry[]; answered: string[] }> {
  const left: WatchEntry[] = [];
  const answered = new Set<string>();
  let offline = false;
  for (const entry of queue) {
    if (offline || entry.serverId !== serverId) {
      left.push(entry);
      continue;
    }
    const sent = await send(entry);
    if (sent === 'offline') {
      offline = true;
      left.push(entry);
    } else answered.add(entry.itemId);
  }
  return { left, answered: [...answered] };
}
