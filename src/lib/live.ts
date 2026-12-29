import type { LiveChannel, ProgrammeSummary } from '@/api/client';

/** The group filter's value for this person's favourites (no playlist group starts with a colon). */
export const FAVORITES = ':favorites';

/** What the group filter looks at: a channel, or a radio station. */
type Grouped = { group?: string | null; favorite: boolean };

/** The groups of the channels, in the order the channels have. */
export function groupsOf(channels: Grouped[]): string[] {
  return [...new Set(channels.map((c) => c.group).filter((g): g is string => !!g))];
}

/** The channels in a group of the filter (all of them without one), in the order everyone sees. */
export function inGroup<T extends Grouped>(channels: T[], group: string | undefined): T[] {
  if (!group) return channels;
  if (group === FAVORITES) return channels.filter((c) => c.favorite);
  return channels.filter((c) => c.group === group);
}

/** The channel `step` places from this one, around the ends; null when there's no other. */
export function neighbour(channels: LiveChannel[], id: string, step: number): LiveChannel | null {
  const from = channels.findIndex((c) => c.id === id);
  if (from < 0) return channels[0] ?? null;
  const to = channels[(from + step + channels.length) % channels.length];
  return to.id === id ? null : to;
}

export type OnNow = LiveChannel & { now: ProgrammeSummary };

/** The channels with something on, favourites first (Home's row). */
export function onNow(channels: LiveChannel[]): OnNow[] {
  return channels
    .filter((c): c is OnNow => c.now != null)
    .sort((a, b) => Number(b.favorite) - Number(a.favorite));
}

/** How far into a programme `now` (ms) is, 0..1. */
export function programmeProgress(programme: { start: string; end: string }, now: number): number {
  const start = Date.parse(programme.start);
  const end = Date.parse(programme.end);
  if (!(end > start)) return 0;
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}

/** "S01E04 · The storm", from what the guide gives. */
export function programmeEpisode(p: { season?: number | null; episode?: number | null; subTitle?: string | null }): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const code = (p.season != null ? `S${two(p.season)}` : '') + (p.episode != null ? `E${two(p.episode)}` : '');
  return [code, p.subTitle].filter(Boolean).join(' · ');
}

/** "RTV Voorbeeld" → "RV": shown when a channel has no logo. */
export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}

/** Local midnight of the day `offset` days after the one `now` is in. */
export function dayStart(now: number, offset: number): Date {
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
}

/** How many days the guide has, today included (at most 14): up to the last one with a programme in it. */
export function guideDays(now: number, coverageEnd: string | null): number {
  const end = coverageEnd ? Date.parse(coverageEnd) : 0;
  let days = 1;
  while (days < 14 && dayStart(now, days).getTime() < end) days++;
  return days;
}

// ---- The stream ---------------------------------------------------------------------------------------------------

/** How long to wait before a stream that broke off is started again, for each time in a row. */
const RESTART_DELAYS = [2000, 5000, 10_000];

/** What happened to a channel's stream so far. */
export type Tries = {
  /** The server converts the channel (its own HLS). */
  converted: boolean;
  /** A picture has shown. */
  played: boolean;
  /** Asked again for play info after a failure before the first picture. */
  asked: boolean;
  /** Asked for the channel converted. */
  convertAsked: boolean;
  /** Times it was started again. */
  restarts: number;
};

export const FIRST_TRY: Tries = { converted: false, played: false, asked: false, convertAsked: false, restarts: 0 };

/**
 * What to do after a failure: ask the server for the channel again after `delay` ms, converted when `convert`; null when
 * there's nothing left to try. `undecodable`: the stream itself can be read (`streamReadable`), so the phone can't play
 * it. Only then is a conversion asked for, since the server converts the channel for everyone from then on.
 */
export function afterFailure(tries: Tries, undecodable: boolean): { convert: boolean; delay: number; tries: Tries } | null {
  if (!tries.played) {
    if (undecodable && !tries.converted && !tries.convertAsked)
      return { convert: true, delay: 0, tries: { ...tries, convertAsked: true } };
    if (!tries.asked) return { convert: tries.convertAsked, delay: 0, tries: { ...tries, asked: true } };
    return null;
  }
  const delay = RESTART_DELAYS[tries.restarts];
  if (delay == null) return null;
  return { convert: tries.convertAsked, delay, tries: { ...tries, restarts: tries.restarts + 1 } };
}

// ---- The window that can be rewound -------------------------------------------------------------------------------

const firstLink = (lines: string[]) => lines.find((l) => l && !l.startsWith('#')) ?? null;

/** The variant a master playlist names (its first); null for a playlist of segments. */
export function variantOf(playlist: string): string | null {
  const lines = playlist.split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith('#EXT-X-STREAM-INF'));
  return at < 0 ? null : firstLink(lines.slice(at + 1));
}

/** The newest segment of a playlist; null without any. */
export function newestSegment(playlist: string): string | null {
  return firstLink(playlist.split(/\r?\n/).reverse());
}

/** Where a link in a playlist leads: `base` is the playlist's own address. */
export function resolveLink(base: string, link: string): string {
  if (/^https?:\/\//.test(link)) return link;
  const origin = /^https?:\/\/[^/]+/.exec(base)?.[0] ?? '';
  if (link.startsWith('/')) return origin + link;
  const path = base.split('?')[0];
  return path.slice(0, path.lastIndexOf('/') + 1) + link;
}

/** The subtitle track a master playlist names (its first); null without one. */
export function subtitlesOf(playlist: string): { link: string; name: string } | null {
  const line = playlist.split(/\r?\n/).find((l) => l.startsWith('#EXT-X-MEDIA:') && l.includes('TYPE=SUBTITLES'));
  const link = line && /URI="([^"]+)"/.exec(line)?.[1];
  return link ? { link, name: /NAME="([^"]+)"/.exec(line)?.[1] ?? 'Subtitles' } : null;
}

/** A segment and when it plays (ms, by the server's clock). */
export type Segment = { link: string; start: number; end: number };

/**
 * The segments of a live playlist, by their dates; none without dates, or for a stream that has ended. A stream that
 * stopped for a moment leaves a gap in the dates. `continuous`: count on from the first date instead, as Android's
 * player does when it says where it is; the iPhone's goes by the dates.
 */
export function segmentsOf(playlist: string, continuous = false): Segment[] {
  const segments: Segment[] = [];
  let at: number | null = null;
  let length = 0;
  for (const line of playlist.split(/\r?\n/)) {
    if (line.startsWith('#EXT-X-ENDLIST')) return [];
    if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) {
      const date = Date.parse(line.slice(25).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
      if (!Number.isNaN(date) && !(continuous && at != null)) at = date;
    } else if (line.startsWith('#EXTINF:')) length = parseFloat(line.slice(8)) * 1000 || 0;
    else if (line && !line.startsWith('#') && at != null) {
      segments.push({ link: line, start: at, end: at + length });
      at += length;
    }
  }
  return segments;
}

/** From the oldest to the newest moment that can be played (ms), by the server's clock. */
export type LiveWindow = { start: number; end: number };

/** The window of a live playlist; null without dates, or for one that has ended. */
export function windowOf(playlist: string, continuous = false): LiveWindow | null {
  const segments = segmentsOf(playlist, continuous);
  const last = segments.at(-1);
  return last && last.end > segments[0].start ? { start: segments[0].start, end: last.end } : null;
}

/** How far from the start of the window a jump keeps away from: that part goes first, and what's known of it is old. */
const START_MARGIN_MS = 20_000;

/** A moment to go to, kept in the window: a little after its start, and not past `live`. */
export function inWindow(target: number, window: LiveWindow, live: number = window.end): number {
  const margin = Math.min(START_MARGIN_MS, (window.end - window.start) / 4);
  return Math.max(window.start + margin, Math.min(target, live));
}

/** "−12:30": how far behind live. */
export function behindLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `−${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
