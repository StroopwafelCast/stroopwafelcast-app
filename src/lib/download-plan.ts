import type { PlaybackInfo } from '@/api/client';
import type { MediaCapabilities } from '../../modules/media-caps';
import type { DownloadQuality } from './download-quality';
import { audioSupported, plannedMethods, QUALITY_BOXES } from './plan';

/**
 * How an item is downloaded: the file as it is (`/stream`), or a conversion the server makes first
 * (`POST /api/files/{id}/downloads`: the video transcoded to `height` or copied, the tracks in `aacTracks` converted).
 */
export type DownloadPlan =
  | { kind: 'file' }
  | { kind: 'convert'; height: number | null; aacTracks: number[] }
  | { kind: 'none'; reason: string };

/** The smallest Quality size the picture fits into (a transcode never makes it bigger), else the largest. */
function sizeClass(video: NonNullable<PlaybackInfo['video']>): number {
  const long = Math.max(video.width ?? 0, video.height ?? 0);
  const short = Math.min(video.width ?? 0, video.height ?? 0);
  for (const q of ['480', '720', '1080', '1440'] as const) {
    const [w, h] = QUALITY_BOXES[q];
    if (long <= w && short <= h) return Number(q);
  }
  return 1440;
}

/**
 * The original goes as it is when the phone plays it directly with every audio track; otherwise the server copies the
 * video and converts the sound it can't play. Video the phone can't decode, HDR on a screen that can't show it and
 * interlaced video are transcoded at their own size (as the player would). A smaller size is always a transcode.
 */
export function downloadPlan(
  info: Pick<PlaybackInfo, 'audio' | 'canTranscode' | 'container' | 'video'>,
  caps: MediaCapabilities | null,
  quality: DownloadQuality,
  /** Whether the server converts a DVD's film for downloading (its `dvd-downloads` feature). */
  { discs = false }: { discs?: boolean } = {},
): DownloadPlan {
  // A DVD's film is always transcoded (the player's plan says so): its original is its own size, converted.
  if (info.container === 'dvd' && !discs) return { kind: 'none', reason: 'The server needs an update to download DVDs.' };
  if (!info.video) return { kind: 'none', reason: 'Only films and episodes with a picture can be downloaded.' };
  const aacTracks = caps ? info.audio.filter((a) => !audioSupported(a, caps)).map((a) => a.index) : [];
  if (quality !== 'original') {
    if (!info.canTranscode) return { kind: 'none', reason: 'A smaller size needs ffmpeg on the server.' };
    return { kind: 'convert', height: Number(quality), aacTracks };
  }
  const plan = plannedMethods(info, caps);
  if (!plan.methods.length) return { kind: 'none', reason: plan.reason ?? 'This file can’t be played on this phone.' };
  if (plan.methods[0] === 'transcode') return { kind: 'convert', height: sizeClass(info.video), aacTracks };
  if (plan.methods[0] === 'direct' && aacTracks.length === 0) return { kind: 'file' };
  if (!info.canTranscode) return { kind: 'none', reason: 'This file needs converting, and the server has no ffmpeg.' };
  return { kind: 'convert', height: null, aacTracks };
}
