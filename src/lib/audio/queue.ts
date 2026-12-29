/**
 * The music queue (pure): what plays, in what order, and what comes next. The web app's rules (its queue.ts): shuffle
 * keeps the song that's playing and shuffles the rest behind it, and off goes back to the order it was in; previous
 * restarts a song more than 3 s in. Entries have keys of their own, so the same song can be queued twice.
 */
export type Repeat = 'off' | 'all' | 'one';

export type QueueEntry<T> = { key: number; track: T };

export type Queue<T> = {
  entries: QueueEntry<T>[];
  /** The order before shuffling, while shuffle is on. */
  original: QueueEntry<T>[] | null;
  index: number;
  repeat: Repeat;
};

export type Random = () => number;

/** Seconds into a song after which "previous" restarts it instead of going back. */
export const RESTART_AFTER = 3;

let nextKey = 1;
const entry = <T>(track: T): QueueEntry<T> => ({ key: nextKey++, track });

export function emptyQueue<T>(repeat: Repeat = 'off'): Queue<T> {
  return { entries: [], original: null, index: -1, repeat };
}

export function current<T>(q: Queue<T>): QueueEntry<T> | null {
  return q.entries[q.index] ?? null;
}

/** Fisher–Yates with the given random source. */
export function shuffled<T>(items: readonly T[], random: Random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A new queue of these songs, playing the one at `at`. Shuffled: that one first (a random one without it). */
export function start<T>(tracks: readonly T[], at: number | null, repeat: Repeat, shuffle = false, random: Random = Math.random): Queue<T> {
  const entries = tracks.map(entry);
  if (!entries.length) return emptyQueue(repeat);
  if (!shuffle) return { entries, original: null, index: Math.min(Math.max(at ?? 0, 0), entries.length - 1), repeat };
  const first = at ?? Math.floor(random() * entries.length);
  const rest = entries.filter((_, i) => i !== first);
  return { entries: [entries[first], ...shuffled(rest, random)], original: entries, index: 0, repeat };
}

/** Where the next button goes: the next song, or the first with repeat all; null at the end. */
export function nextIndex<T>(q: Queue<T>): number | null {
  if (q.index + 1 < q.entries.length) return q.index + 1;
  return q.repeat === 'all' && q.entries.length ? 0 : null;
}

/** Where the previous button goes; null: back to the start of this song. */
export function previousIndex<T>(q: Queue<T>, position: number): number | null {
  return position > RESTART_AFTER || q.index <= 0 ? null : q.index - 1;
}

/** Right after the song that's playing (and in the original order too, when shuffled). */
export function playNext<T>(q: Queue<T>, tracks: readonly T[]): Queue<T> {
  const added = tracks.map(entry);
  const after = (list: QueueEntry<T>[], at: number) => [...list.slice(0, at + 1), ...added, ...list.slice(at + 1)];
  const playing = current(q)?.key;
  return {
    ...q,
    entries: after(q.entries, q.index),
    original: q.original && after(q.original, q.original.findIndex((e) => e.key === playing)),
  };
}

/** At the end of the queue. */
export function add<T>(q: Queue<T>, tracks: readonly T[]): Queue<T> {
  const added = tracks.map(entry);
  return { ...q, entries: [...q.entries, ...added], original: q.original && [...q.original, ...added] };
}

/** Takes a song out of the queue; the one playing can't be. */
export function remove<T>(q: Queue<T>, key: number): Queue<T> {
  const at = q.entries.findIndex((e) => e.key === key);
  if (at < 0 || at === q.index) return q;
  const without = (list: QueueEntry<T>[]) => list.filter((e) => e.key !== key);
  return {
    ...q,
    entries: without(q.entries),
    original: q.original && without(q.original),
    index: at < q.index ? q.index - 1 : q.index,
  };
}

/** On: the song that's playing stays and the rest are shuffled behind it. Off: the order it was in, carrying on. */
export function toggleShuffle<T>(q: Queue<T>, random: Random = Math.random): Queue<T> {
  const playing = current(q);
  if (!playing) return q;
  if (q.original)
    return { ...q, entries: q.original, original: null, index: Math.max(0, q.original.findIndex((e) => e.key === playing.key)) };
  const rest = q.entries.filter((e) => e.key !== playing.key);
  return { ...q, entries: [playing, ...shuffled(rest, random)], original: q.entries, index: 0 };
}

export function cycleRepeat<T>(q: Queue<T>): Queue<T> {
  return { ...q, repeat: q.repeat === 'off' ? 'all' : q.repeat === 'all' ? 'one' : 'off' };
}

/**
 * The songs the phone's player gets after the one that's playing, at most `most`: with repeat all, the queue goes round
 * (also for a queue of one song). Topped up at every song, so a library of thousands never goes to the player at once.
 */
export function ahead<T>(q: Queue<T>, most: number): QueueEntry<T>[] {
  const after = q.entries.slice(q.index + 1, q.index + 1 + most);
  if (q.repeat !== 'all' || q.index < 0) return after;
  return [...after, ...q.entries.slice(0, q.index + 1)].slice(0, most);
}

/** How many of the songs ahead the player has already, from the first on: the rest of its list is replaced. */
export function sameUntil(loaded: readonly number[], wanted: readonly number[]): number {
  let same = 0;
  while (same < loaded.length && same < wanted.length && loaded[same] === wanted[same]) same++;
  return same;
}
