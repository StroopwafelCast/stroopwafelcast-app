import type { PlaybackInfo, Schemas } from '@/api/client';
import type { DownloadPlan } from './download-plan';
import { type Quality, qualityChoices } from './plan';

/** The server's predicted sizes of an item's download (`POST /api/downloads/sizes`). */
export type ItemSizes = Schemas['ItemDownloadSizes'];

/** What a download is made at: the original, or a Quality menu size the server transcodes it to. */
export type DownloadQuality = 'original' | Exclude<Quality, 'auto'>;

/** Every choice, largest first: what a season or a series offers before each episode is known. */
export const ALL_DOWNLOAD_QUALITIES: DownloadQuality[] = ['original', '1440', '1080', '720', '480'];

/** A stored ceiling read back: anything the app doesn't know (an older or newer app wrote it) is the original. */
export function asDownloadQuality(value: string | null | undefined): DownloadQuality {
  return (ALL_DOWNLOAD_QUALITIES as string[]).includes(value ?? '') ? (value as DownloadQuality) : 'original';
}

/** An item's choices: the original, then the sizes smaller than it (none without ffmpeg on the server). */
export function downloadChoices(info: Pick<PlaybackInfo, 'video' | 'canTranscode'>): DownloadQuality[] {
  return ['original', ...qualityChoices(info)];
}

/**
 * The choice to start on for an item, from the last one picked (the ceiling): the ceiling when the item is bigger, its
 * original when it isn't. 1080p picked: a 4K film starts on 1080p, a 720p one on its original, a 1080p one on its
 * original (1080p already).
 */
export function defaultQuality(ceiling: DownloadQuality, choices: DownloadQuality[]): DownloadQuality {
  return choices.includes(ceiling) ? ceiling : 'original';
}

/**
 * The ceiling after a download: what was picked, unless it's what the sheet started on (taking a 720p film's original
 * under a 1080p ceiling keeps the ceiling at 1080p for the next 4K one).
 */
export function nextCeiling(ceiling: DownloadQuality, picked: DownloadQuality, initial: DownloadQuality): DownloadQuality {
  return picked === initial ? ceiling : picked;
}

/** The common name of a picture's size: 4K, 1080p (a wide 1920×800 film too), or its height. */
export function sizeName(width: number | null | undefined, height: number | null | undefined): string | null {
  if (!width || !height) return null;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const names: [number, number, string][] = [
    [854, 480, '480p'],
    [1280, 720, '720p'],
    [1920, 1080, '1080p'],
    [2560, 1440, '1440p'],
    [3840, 2160, '4K'],
  ];
  // The first size it fits (a few pixels over count: 1920×1088) and nearly fills one way (a wide 1920×800 film is
  // 1080p); anything else by its height (a 720×576 DVD is 576p).
  const fits = names.find(([w, h]) => long <= w * 1.02 && short <= h * 1.02 && (long >= w * 0.9 || short >= h * 0.9));
  return fits ? fits[2] : `${short}p`;
}

/** "Original · 4K", "1080p". */
export function qualityLabel(quality: DownloadQuality, video?: PlaybackInfo['video']): string {
  if (quality !== 'original') return `${quality}p`;
  const size = sizeName(video?.width, video?.height);
  return size ? `Original · ${size}` : 'Original';
}

/** A plan's bytes by the server's prediction: the file as it is, the video copied, or transcoded to a size. */
export function plannedBytes(plan: DownloadPlan, sizes: ItemSizes): number | null {
  if (plan.kind === 'file') return sizes.original ?? null;
  if (plan.kind !== 'convert') return null;
  if (plan.height == null) return sizes.copy ?? null;
  return sizes.sizes.find((s) => s.height === plan.height)?.bytes ?? null;
}

/** A smaller size predicted at this share of the original or more isn't worth it: the original looks better. */
export const WORTH = 0.9;

/**
 * The choices worth offering: a size whose prediction is at least 90% of the original's is left out (a lean
 * original is often smaller than a conversion of it). Without predictions, every choice.
 */
export function worthChoices(choices: DownloadQuality[], bytes: (q: DownloadQuality) => number | null): DownloadQuality[] {
  const original = bytes('original');
  if (original == null) return choices;
  return choices.filter((q) => {
    if (q === 'original') return true;
    const b = bytes(q);
    return b == null || b < original * WORTH;
  });
}

/** An item's choices worth offering by the server's sizes alone (a season's episode, before its playback info). */
export function sizedChoices(sizes: ItemSizes): DownloadQuality[] {
  const info = { video: { width: sizes.width, height: sizes.height } as PlaybackInfo['video'], canTranscode: true };
  return worthChoices(downloadChoices(info), (q) =>
    q === 'original' ? (sizes.original ?? null) : (sizes.sizes.find((s) => s.height === Number(q))?.bytes ?? null),
  );
}

/**
 * A season's or a series' bytes at a quality: each episode at the choice the quality starts it on (its original
 * where that's about as small), with whether any episode is converted at that quality at all (else it's no choice).
 */
export function groupBytes(episodes: ItemSizes[], quality: DownloadQuality): { bytes: number; converts: boolean } {
  let bytes = 0;
  let converts = false;
  for (const e of episodes) {
    const q = defaultQuality(quality, sizedChoices(e));
    if (q === 'original') bytes += e.original ?? 0;
    else {
      converts = true;
      bytes += e.sizes.find((s) => s.height === Number(q))?.bytes ?? 0;
    }
  }
  return { bytes, converts };
}

/** The server's bitrate cap for each size (its TranscodePlan.MaxrateKbps for the Quality menu), plus the audio. */
const KBPS: Record<Exclude<DownloadQuality, 'original'>, number> = { '1440': 16_000, '1080': 10_000, '720': 5_000, '480': 2_000 };

/**
 * At most this many bytes: the cap's rate over the film's length (the encoder often stays well below it). Only for a
 * server that doesn't predict sizes.
 */
export function estimatedBytes(quality: DownloadQuality, seconds: number, originalBytes?: number | null): number | null {
  if (quality === 'original') return originalBytes ?? null;
  return Math.round(((KBPS[quality] + 192) * 1000 * seconds) / 8);
}

/** 4.2 GB, 650 MB. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
