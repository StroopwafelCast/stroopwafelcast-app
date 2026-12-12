import type { Schemas } from '@/api/client';
import type { Transfer } from '../../modules/downloads';
import type { DownloadPlan } from './download-plan';
import { type DownloadQuality, formatBytes } from './download-quality';

/**
 * Where a download is: `queued` (nothing asked yet), `preparing` (the server converts it), `ready` (converted, not yet
 * handed to the phone's download service), `downloading`, `finishing` (subtitles and pictures), `done`, `failed`.
 */
export type DownloadState = 'queued' | 'preparing' | 'ready' | 'downloading' | 'finishing' | 'done' | 'failed';

export type Download = {
  /** `${serverId}:${itemId}`. */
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
  /** 0–1 of the current step. */
  progress: number;
  bytes?: number | null;
  total?: number | null;
  /** The server's conversion, while it has one for this download. */
  job?: string | null;
  /** The phone's download service's id while transferring. */
  transfer?: number | null;
  /** Why it isn't moving: the server's queue, Wi-Fi, any connection. */
  waiting?: 'server' | 'wifi' | 'network' | null;
  message?: string | null;
  /** The video, once downloaded. */
  path?: string | null;
  /** Text subtitles saved beside it, by the track's key. */
  subtitles?: Record<string, string>;
  addedAt: number;
  /** Where it was watched to offline, not yet told to the server. */
  position?: { seconds: number; ended: boolean } | null;
  /** Where it was last watched to on this phone (0 after the end), to resume from without the server. */
  resumeAt?: number | null;
};

export const ACTIVE: DownloadState[] = ['queued', 'preparing', 'ready', 'downloading', 'finishing'];

export const isActive = (d: Download) => ACTIVE.includes(d.state);

/** The server's answer about its conversion (null: it has none, after a restart; ask again). */
export function afterJob(d: Download, status: Schemas['DownloadStatus'] | null): Download {
  if (!status) return { ...d, job: null, state: 'queued', progress: 0 };
  switch (status.state) {
    case 'Queued':
      return { ...d, job: status.id, state: 'preparing', progress: 0, waiting: 'server' };
    case 'Converting':
      return { ...d, job: status.id, state: 'preparing', progress: status.progress, waiting: null };
    case 'Ready':
      return { ...d, job: status.id, state: 'ready', progress: 1, waiting: null, total: status.bytes };
    case 'Failed':
      return { ...d, state: 'failed', message: status.message ?? 'The server couldn’t convert this file.', waiting: null };
    default:
      // A state a newer server knows and this app doesn't: keep asking.
      return d;
  }
}

/** DownloadManager's reasons in words (an HTTP status, or its ERROR_ codes). */
export function transferError(reason: number): string {
  if (reason === 1006) return 'Not enough space on this phone.';
  if (reason === 401 || reason === 403) return 'The server refused it. Sign in again.';
  if (reason === 404) return 'The server no longer has this file.';
  if (reason >= 500 && reason < 600) return `The server had a problem (${reason}).`;
  return 'The download stopped.';
}

/** The phone's download service's answer (undefined: it doesn't know the id, it was stopped from its notification). */
export function afterTransfer(d: Download, t: Transfer | undefined, allowMetered: boolean): Download {
  if (!t) return { ...d, state: 'failed', transfer: null, message: 'The download was stopped.', waiting: null };
  const sizes = { bytes: t.bytes, total: t.total > 0 ? t.total : d.total, progress: t.total > 0 ? t.bytes / t.total : 0 };
  switch (t.status) {
    case 'done':
      return { ...d, ...sizes, state: 'finishing', progress: 1, waiting: null };
    case 'failed':
      return { ...d, state: 'failed', transfer: null, message: transferError(t.reason), waiting: null };
    case 'running':
      return { ...d, ...sizes, state: 'downloading', waiting: null };
    default:
      // Pending or paused: for Wi-Fi when mobile data isn't allowed, else for any connection (or a retry).
      return { ...d, ...sizes, state: 'downloading', waiting: allowMetered ? 'network' : 'wifi' };
  }
}

/** Back to the start, keeping nothing of the attempt that failed. */
export function retried(d: Download): Download {
  return { ...d, state: 'queued', progress: 0, job: null, transfer: null, message: null, waiting: null, bytes: null };
}

/** One line about where it is, for its row. */
export function describe(d: Download): string {
  switch (d.state) {
    case 'queued':
      return 'Queued';
    case 'preparing':
      return d.waiting === 'server' ? 'Waiting for the server' : `Preparing on the server · ${Math.floor(d.progress * 100)}%`;
    case 'ready':
      return 'Starting';
    case 'downloading':
      if (d.waiting === 'wifi') return 'Waiting for Wi-Fi';
      if (d.waiting === 'network') return 'Waiting for a connection';
      return d.total ? `${formatBytes(d.bytes ?? 0)} of ${formatBytes(d.total)}` : 'Downloading';
    case 'finishing':
      return 'Finishing';
    case 'done':
      return d.total ? formatBytes(d.total) : 'Downloaded';
    case 'failed':
      return d.message ?? 'Failed';
  }
}

/** All of a series' downloads, by season then episode. */
export function episodeOrder(a: Download, b: Download): number {
  return (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0) || (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0);
}
