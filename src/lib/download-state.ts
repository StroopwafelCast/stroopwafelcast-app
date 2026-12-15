import type { Schemas } from '@/api/client';
import type { Transfer } from '../../modules/downloads';
import type { DownloadPlan } from './download-plan';
import { type DownloadQuality, formatBytes } from './download-quality';

/**
 * Where a download is: `queued` (not started), `downloading` (the phone's downloader fetches it, a server conversion
 * while it's written), `finishing` (subtitles and pictures), `done`, `failed`. Downloads from before the app fetched
 * conversions while they were written may still say `preparing` or `ready`: they start over ([upgraded]).
 */
export type DownloadState = 'queued' | 'downloading' | 'finishing' | 'done' | 'failed' | 'preparing' | 'ready';

export type Download = {
  /** `${serverId}:${itemId}`; also its transfer's key in the phone's downloader. */
  key: string;
  serverId: string;
  itemId: string;
  fileId: string;
  kind: string;
  title: string;
  seriesId?: string | null;
  seriesTitle?: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  episodeNumberEnd?: number | null;
  /** Seconds. */
  duration: number;
  quality: DownloadQuality;
  plan: Exclude<DownloadPlan, { kind: 'none' }>;
  state: DownloadState;
  /** 0–1: of the film on the phone (a conversion), or of its bytes (a file as it is). */
  progress: number;
  bytes?: number | null;
  /** The size: estimated before it's known, then the server's. */
  total?: number | null;
  /** Seconds left, while it moves. */
  left?: number | null;
  /** The server's conversion, while it has one for this download. */
  job?: string | null;
  /** An earlier app's DownloadManager id (only to stop it, [upgraded]). */
  transfer?: number | null;
  /**
   * Whether it may use mobile data: asked when it was added on mobile data (else it waits for Wi-Fi). Left out by an
   * earlier app, which had one setting for every download.
   */
  mobileData?: boolean;
  /** Why it isn't moving: the server's queue, Wi-Fi, any connection. */
  waiting?: 'server' | 'wifi' | 'network' | null;
  message?: string | null;
  /** The video, once downloaded. */
  path?: string | null;
  /** Subtitles saved beside it (text, a DVD's units, a file's pictures), by the track's key. */
  subtitles?: Record<string, string>;
  addedAt: number;
  /** An earlier app's position watched offline, not yet told to the server: moved into the watch queue at start. */
  position?: { seconds: number; ended: boolean } | null;
  /** Where it was last watched to, here or on the server as the phone last heard (0 after the end): resumed from without the server. */
  resumeAt?: number | null;
  /** Played, as the phone last knows it (unknown until watched, marked or its page seen). */
  played?: boolean | null;
  /** The server file's version this was made from (a server that says it). */
  version?: string | null;
  /** The server's file changed (or went) since: a newer version is there. */
  outdated?: boolean;
  /** A DVD's menus, saved beside its film (the disc's page offline): what they take up. */
  menu?: { bytes: number } | null;
  /** A DVD's player state (registers, where to resume) last left on this phone, and whether the server has it. */
  discState?: { state: string; sent: boolean } | null;
};

export const ACTIVE: DownloadState[] = ['queued', 'downloading', 'finishing', 'preparing', 'ready'];

export const isActive = (d: Download) => ACTIVE.includes(d.state);

/** Whether it's fetched from a server conversion (indexed at the end), rather than the file as it is. */
export const isConverted = (d: Download) => d.plan.kind === 'convert';

/**
 * A download as an earlier version of the app left it: one waiting on the server or in Android's DownloadManager starts
 * over (this downloader fetches conversions while they're written). Finished ones stay, and still play.
 */
export function upgraded(d: Download): Download {
  const old = d.state === 'preparing' || d.state === 'ready' || (d.state === 'downloading' && d.transfer != null);
  const lost = d.state === 'finishing' && !d.path;
  if (!old && !lost) return d;
  return { ...d, state: 'queued', progress: 0, job: null, transfer: null, bytes: null, waiting: null, left: null };
}

/** The server's conversion, asked for: its id and the version of the file it's made from. */
export function afterJob(d: Download, status: Schemas['DownloadStatus']): Download {
  if (status.state === 'Failed')
    return { ...d, state: 'failed', message: status.message ?? 'The server couldn’t convert this file.', waiting: null };
  return { ...d, job: status.id, version: status.version ?? d.version, state: 'downloading', waiting: status.state === 'Queued' ? 'server' : null };
}

/** A failed transfer's reason in words. */
export function transferError(t: Pick<Transfer, 'code' | 'error'>): string {
  switch (t.code) {
    case 'space':
      return 'Not enough space on this phone.';
    case 'auth':
      return 'The server refused it. Sign in again.';
    case 'gone':
      return 'The server no longer has this file.';
    default:
      return t.error ? `The download stopped: ${t.error}` : 'The download stopped.';
  }
}

/**
 * The phone's downloader's answer. Undefined: it doesn't know the transfer (it was lost): started again. A conversion
 * the server no longer has (`gone`) is asked for again: the same attempt carries on, another starts over.
 */
export function afterTransfer(d: Download, t: Transfer | undefined): Download {
  if (!t) return { ...d, state: 'queued', waiting: null };
  const sizes = {
    bytes: t.bytes,
    total: t.total > 0 ? t.total : d.total,
    progress: isConverted(d)
      ? d.duration > 0
        ? Math.min(1, t.seconds / d.duration)
        : 0
      : t.total > 0
        ? Math.min(1, t.bytes / t.total)
        : 0,
  };
  switch (t.status) {
    case 'done':
      // A conversion stopped early (an older server's, cut off by a restart) is short of the film: not the download.
      if (isConverted(d) && d.duration > 0 && t.seconds < d.duration - Math.max(10, d.duration * 0.02))
        return { ...d, state: 'failed', message: 'The server’s copy ended early.', waiting: null, left: null, job: null };
      return { ...d, ...sizes, state: 'finishing', progress: 1, path: t.path, waiting: null, left: null };
    case 'failed':
      if (t.code === 'gone' && isConverted(d)) return { ...d, state: 'queued', job: null, waiting: null };
      return { ...d, state: 'failed', message: transferError(t), waiting: null, left: null };
    default:
      return { ...d, ...sizes, state: 'downloading', waiting: t.waiting };
  }
}

/** Back to the start, keeping nothing of the attempt that failed. */
export function retried(d: Download): Download {
  return { ...d, state: 'queued', progress: 0, job: null, transfer: null, message: null, waiting: null, bytes: null, left: null };
}

/** A sample of a download's progress: when, and how far (0–1). */
export type Sample = { at: number; progress: number };

/**
 * Seconds left, from how fast it went over the last minute of [samples] (oldest first); null until it has 10 s of them
 * or while it doesn't move.
 */
export function secondsLeft(samples: Sample[], now: number): number | null {
  const recent = samples.filter((s) => now - s.at <= 60_000);
  if (recent.length < 2) return null;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const span = (last.at - first.at) / 1000;
  const gained = last.progress - first.progress;
  if (span < 10 || gained <= 0) return null;
  return ((1 - last.progress) / gained) * span;
}

/** "about 6 min left", "under a minute left", "about 1 h 20 min left". */
export function describeLeft(seconds: number): string {
  if (seconds < 60) return 'under a minute left';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `about ${hours} h ${rest} min left` : `about ${hours} h left`;
}

/** One line about where it is, for its row. */
export function describe(d: Download): string {
  switch (d.state) {
    case 'queued':
    case 'preparing':
    case 'ready':
      return 'Queued';
    case 'downloading':
      if (d.waiting === 'wifi') return 'Waiting for Wi-Fi';
      if (d.waiting === 'network') return 'Waiting for a connection';
      if (d.waiting === 'server' && d.progress === 0) return 'Waiting for the server';
      return [`${Math.floor(d.progress * 100)}%`, d.left != null ? describeLeft(d.left) : null].filter(Boolean).join(' · ');
    case 'finishing':
      return 'Finishing';
    case 'done':
      if (d.outdated) return 'Newer version on the server';
      return d.total ? formatBytes(d.total) : 'Downloaded';
    case 'failed':
      return d.message ?? 'Failed';
  }
}

/** All of a series' downloads, by season then episode. */
export function episodeOrder(a: Download, b: Download): number {
  return (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0) || (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0);
}
