import type { PlaybackInfo } from '@/api/client';
import { QUALITY_BOXES, type Quality, qualityChoices, smallerThanSource } from './plan';

/**
 * Auto that follows the connection, as the web's player does (its auto-quality.ts, the server's
 * docs/auto-quality.md): no ladder of pre-encoded sizes on a home server, so Auto starts another stream at another
 * size when the connection calls for it. Where a film starts: the original, unless the speed this phone last measured
 * on this network says it won't fit, or a short speed test before the film (speed-test.ts) says so. Down at once on a
 * stall or when the buffer runs low; up only slowly, after a speed test with the buffer full.
 *
 * Unlike the web, the app can't see the stream's bytes (expo-video plays it), so it judges the connection by how fast
 * the buffer grows (`BufferTrend`), and a switch restarts the stream at the playhead, as a seek does.
 *
 * On mobile data Auto keeps to a limit the viewer sets in Account (720p unless changed): `capped`. A size picked in the
 * Quality menu plays as picked (the user's call, 2026-12-13).
 */

/** A rung: what Auto plays by itself ("auto": the original, or fitted to the screen) or a converted size, with the bitrate it needs. */
export type Level = { quality: Quality; bitrate: number };

/** Each size's bitrate cap on the server (TranscodePlan.MaxrateKbps for the Quality menu). */
const SIZE_BITRATES: Record<Exclude<Quality, 'auto'>, number> = {
  '1440': 16_000_000,
  '1080': 10_000_000,
  '720': 5_000_000,
  '480': 2_000_000,
};

/** Peaks above a file's average bitrate (a Blu-ray rip can double it for a scene). */
const PEAK_FACTOR = 1.3;

/** Only a level whose bitrate is within this share of the measured speed is chosen. */
export const SAFETY = 0.7;
/** Below this much buffered ahead, a connection that delivers less than RATIO_LOW × real time is too slow. */
export const LOW_BUFFER_SECONDS = 8;
export const RATIO_LOW = 1.1;
/** Up only to a level within this share of the measured speed (more margin than down: a wrong step up stalls). */
export const UP_SAFETY = 0.6;
/** Up only while at least this much is buffered ahead, for FULL_FOR (the connection keeps the buffer full). */
export const FULL_AHEAD = 15;
export const FULL_FOR = 10_000;
/** A new stream isn't judged until it has played this long (ms): it fills its buffer first. */
export const SETTLE = 10_000;

/**
 * The ladder for a film, best first: what Auto plays by itself, then the converted sizes smaller than the film and no
 * larger than `screen` (a 1440p picture on a 1080p screen costs more and shows nothing more).
 */
export function ladder(info: Pick<PlaybackInfo, 'video' | 'canTranscode'>, screen?: readonly [number, number]): Level[] {
  const original = (info.video?.bitrate ?? 0) * PEAK_FACTOR;
  const levels: Level[] = [{ quality: 'auto', bitrate: original || Infinity }];
  // Every smaller size is a transcode: without ffmpeg on the server there's nothing to switch to.
  for (const q of qualityChoices(info)) {
    const [w, h] = QUALITY_BOXES[q];
    if (screen && (w > screen[0] || h > screen[1])) continue;
    const bitrate = SIZE_BITRATES[q];
    // A size that needs as much as Auto's own stream saves nothing.
    if (bitrate < levels[0].bitrate) levels.push({ quality: q, bitrate });
  }
  return levels;
}

/**
 * The ladder on mobile data with a `limit`: the levels no larger than it. Auto's own stream stays when the film is no
 * larger than the limit (it plays as it is); a larger film's top is the limit. Nothing smaller to go to (no ffmpeg):
 * the ladder as it is.
 */
export function capped(
  levels: Level[],
  info: Pick<PlaybackInfo, 'video'>,
  limit: Exclude<Quality, 'auto'> | null,
): Level[] {
  if (!limit) return levels;
  const [w, h] = QUALITY_BOXES[limit];
  const kept = levels.filter((l) =>
    l.quality === 'auto' ? !smallerThanSource(info, limit) : QUALITY_BOXES[l.quality][0] <= w && QUALITY_BOXES[l.quality][1] <= h,
  );
  return kept.length ? kept : levels;
}

/**
 * The level to drop to from `current`: the best one within SAFETY × `bandwidth`, and always at least one step down (a
 * stall says the current one doesn't fit). Null when there's nothing lower.
 */
export function lowerLevel(levels: Level[], current: Quality, bandwidth: number | null): Level | null {
  const at = Math.max(0, levels.findIndex((l) => l.quality === current));
  const lower = levels.slice(at + 1);
  if (lower.length === 0) return null;
  if (bandwidth === null) return lower[0];
  return lower.find((l) => l.bitrate <= SAFETY * bandwidth) ?? lower[lower.length - 1];
}

/** The level to climb to from `current`: the best one above it within UP_SAFETY × `bandwidth`. Null when none fits. */
export function higherLevel(levels: Level[], current: Quality, bandwidth: number | null): Level | null {
  if (bandwidth === null) return null;
  const at = levels.findIndex((l) => l.quality === current);
  // A level that isn't on the ladder (it was capped away): anything on it is a step to take.
  const above = at < 0 ? levels : levels.slice(0, at);
  return above.find((l) => l.bitrate <= UP_SAFETY * bandwidth) ?? null;
}

/**
 * Where a film starts on Auto: the best level within SAFETY × the speed, or the top of the ladder when it fits or no
 * speed is known.
 */
export function startLevel(levels: Level[], speed: number | null): Level {
  if (speed === null || levels.length < 2) return levels[0];
  return levels.find((l) => l.bitrate <= SAFETY * speed) ?? levels[levels.length - 1];
}

/**
 * Whether to test the connection before a film starts: only when there's a size to choose, and this network's
 * remembered speed is missing (or too old) or says the top won't fit. A remembered speed only ever skips the test by
 * saying the top fits; a "lower" is checked first, so one bad evening doesn't make the next film start blurry.
 */
export function needsSpeedTest(levels: Level[], remembered: number | null): boolean {
  if (levels.length < 2) return false;
  return remembered === null || startLevel(levels, remembered) !== levels[0];
}

/**
 * How long after a drop Auto waits before it may climb again: 30 s after the first drop in a film, doubling with each
 * drop after it (a connection that keeps dropping isn't worth chasing), at most 10 minutes.
 */
export function upHold(drops: number): number {
  return drops === 0 ? 0 : Math.min(30_000 * 2 ** (drops - 1), 600_000);
}

/** A remembered speed this old says nothing about where the phone is now. */
export const REMEMBER_FOR = 7 * 24 * 3600_000;
/** Networks remembered (home, work, a friend's; on mobile data mostly a new one each time). */
export const REMEMBER_NETWORKS = 5;

type Remembered = Record<string, { bps: number; at: number }>;

/** The stored speeds, `{ [network]: { bps, at } }`; junk is left out. */
function rememberedSpeeds(text: string | null): Remembered {
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const speeds: Remembered = {};
    for (const [network, value] of Object.entries(parsed)) {
      const { bps, at } = (value ?? {}) as { bps?: unknown; at?: unknown };
      if (typeof bps === 'number' && typeof at === 'number' && bps > 0) speeds[network] = { bps, at };
    }
    return speeds;
  } catch {
    return {};
  }
}

/** The speed this phone last measured on `network` (`PlaybackInfo.network`), or null: none, or over REMEMBER_FOR old. */
export function readRemembered(text: string | null, network: string, now: number): number | null {
  const speed = rememberedSpeeds(text)[network];
  if (!speed || now - speed.at > REMEMBER_FOR || speed.at > now) return null;
  return speed.bps;
}

/** `text` with `bps` as the speed on `network`, keeping the REMEMBER_NETWORKS most recent networks. */
export function rememberedText(text: string | null, network: string, bps: number, now: number): string {
  const speeds = rememberedSpeeds(text);
  speeds[network] = { bps: Math.round(bps), at: now };
  const recent = Object.entries(speeds)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, REMEMBER_NETWORKS);
  return JSON.stringify(Object.fromEntries(recent));
}

/** Readings over this span (ms) make the buffer's rate. */
const TREND_SPAN = 6_000;
/** Above this much buffered ahead the player may have stopped loading (its buffer is full): its rate says nothing. */
const LOADING_BELOW = 20;

/**
 * How fast the film arrives, from the buffer: seconds of film added to the buffer per second, while it isn't full
 * (the web times the stream's bytes; expo-video doesn't show them). Under 1 the connection (or the server's
 * transcode) can't keep up with real time. Times are in ms, positions in seconds of the stream.
 */
export class BufferTrend {
  private readings: { at: number; buffered: number }[] = [];

  reset() {
    this.readings = [];
  }

  /** A reading while playing: the buffer's end and the playhead. Ignored when unknown or while the buffer is full. */
  add(at: number, buffered: number, current: number) {
    if (buffered < 0 || buffered - current >= LOADING_BELOW) {
      this.readings = [];
      return;
    }
    this.readings.push({ at, buffered });
    this.readings = this.readings.filter((r) => at - r.at <= TREND_SPAN);
  }

  /** Seconds of film per second, once there are readings over most of TREND_SPAN; else null. */
  rate(): number | null {
    const first = this.readings[0];
    const last = this.readings[this.readings.length - 1];
    if (!first || last.at - first.at < TREND_SPAN * 0.8) return null;
    return Math.max(0, (last.buffered - first.buffered) / ((last.at - first.at) / 1000));
  }
}

/**
 * Whether the connection can't keep up: a stall while playing, or little buffered and the film arriving at not much
 * more than real time (it will stall soon).
 */
export function tooSlow({ stalled, ahead, rate }: { stalled: boolean; ahead: number; rate: number | null }): boolean {
  if (stalled) return true;
  return rate !== null && ahead < LOW_BUFFER_SECONDS && rate < RATIO_LOW;
}

/** About the speed the buffer's rate says, for a stream that needs `bitrate`; null when either isn't known. */
export function speedFromRate(rate: number | null, bitrate: number): number | null {
  return rate === null || !Number.isFinite(bitrate) ? null : rate * bitrate;
}
