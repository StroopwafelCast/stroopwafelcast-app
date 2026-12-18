import type { PlaybackInfo } from '@/api/client';
import type { MediaCapabilities } from '../../modules/media-caps';
import type { Method } from './stream';

type Video = NonNullable<PlaybackInfo['video']>;
type Audio = PlaybackInfo['audio'][number];

/** The ways to play a file on this phone, best first; empty with a reason when none can work. */
export type Plan = { methods: Method[]; reason?: string };

/** The player's Quality: Auto, or a box the picture is transcoded into. */
export type Quality = 'auto' | '1440' | '1080' | '720' | '480';

/** The box of each choice (wide films come out less tall). */
export const QUALITY_BOXES: Record<Exclude<Quality, 'auto'>, [number, number]> = {
  '1440': [2560, 1440],
  '1080': [1920, 1080],
  '720': [1280, 720],
  '480': [854, 480],
};

/** Whether the film is larger than the size (so the size is a smaller transcode of it). */
export function smallerThanSource(info: Pick<PlaybackInfo, 'video'>, q: Exclude<Quality, 'auto'>) {
  const [w, h] = QUALITY_BOXES[q];
  const width = info.video?.width ?? 0;
  const height = info.video?.height ?? 0;
  return Math.max(width, height) > w || Math.min(width, height) > h;
}

/** The sizes smaller than the source (only those mean anything), largest first; none without ffmpeg. */
export function qualityChoices(info: Pick<PlaybackInfo, 'video' | 'canTranscode'>): Exclude<Quality, 'auto'>[] {
  if (!info.canTranscode) return [];
  return (['1440', '1080', '720', '480'] as const).filter((q) => smallerThanSource(info, q));
}

/** Containers Media3 reads as they are. */
const CONTAINERS = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'ts'];

/** ffprobe's codec names → Android's decoder MIME types. */
const VIDEO_MIME: Record<string, string> = {
  h264: 'video/avc',
  hevc: 'video/hevc',
  av1: 'video/av01',
  vp9: 'video/x-vnd.on2.vp9',
  vp8: 'video/x-vnd.on2.vp8',
  mpeg4: 'video/mp4v-es',
  mpeg2video: 'video/mpeg2',
};

const AUDIO_MIME: Record<string, string> = {
  aac: 'audio/mp4a-latm',
  mp3: 'audio/mpeg',
  mp2: 'audio/mpeg-l2',
  opus: 'audio/opus',
  flac: 'audio/flac',
  vorbis: 'audio/vorbis',
  ac3: 'audio/ac3',
  eac3: 'audio/eac3',
  dts: 'audio/vnd.dts',
  truehd: 'audio/true-hd',
};

/**
 * The profiles that decode more than 8 bits (MediaCodecInfo.CodecProfileLevel): HEVC Main 10 (and its HDR10 and HDR10+
 * forms), AV1 Main 10 (and HDR10, HDR10+), VP9 profile 2 (and its HDR forms), H.264 High 10.
 */
const TEN_BIT_PROFILES: Record<string, number[]> = {
  'video/hevc': [0x2, 0x1000, 0x2000],
  'video/av01': [0x2, 0x1000, 0x2000],
  'video/x-vnd.on2.vp9': [0x4, 0x1000, 0x2000, 0x8, 0x4000, 0x8000],
  'video/avc': [0x10],
};

/** Whether a decoder on this phone takes the video at its size and bit depth. */
export function videoSupported(v: Video, caps: MediaCapabilities): boolean {
  if (v.dvProfile === 5) return false; // Dolby Vision 5: wrong colours without a Dolby decoder
  const mime = VIDEO_MIME[v.codec];
  const decoder = mime && caps.video[mime];
  if (!decoder) return false;
  const long = Math.max(v.width ?? 0, v.height ?? 0);
  const short = Math.min(v.width ?? 0, v.height ?? 0);
  if (long > Math.max(decoder.maxWidth, decoder.maxHeight) || short > Math.min(decoder.maxWidth, decoder.maxHeight))
    return false;
  if ((v.bitDepth ?? 8) > 8) {
    const tenBit = TEN_BIT_PROFILES[mime] ?? [];
    if (!decoder.profiles.some((p) => tenBit.includes(p))) return false;
  }
  return true;
}

/** Whether this phone decodes the sound as it is (PCM always). */
/** The audio codecs (ffprobe names) this phone plays, for the server's download sizes. */
export function playableAudioCodecs(caps: MediaCapabilities): string[] {
  return Object.keys(AUDIO_MIME).filter((codec) => caps.audio.includes(AUDIO_MIME[codec]));
}

export function audioSupported(a: Audio, caps: MediaCapabilities): boolean {
  if (a.codec.startsWith('pcm_')) return true;
  const mime = AUDIO_MIME[a.codec];
  return !!mime && caps.audio.includes(mime);
}

/** HDR10, HLG or Dolby Vision. */
export function isHdr(v: PlaybackInfo['video']): boolean {
  return !!v && (v.hdr != null || v.dvProfile != null);
}

/** Whether the screen shows this video's HDR (else it comes out grey and flat, and the server tone-maps it). */
function showsHdr(v: Video, caps: MediaCapabilities): boolean {
  if (v.dvProfile != null) return caps.hdr.includes('dolby-vision') || caps.hdr.includes('hdr10');
  const kind = (v.hdr ?? '').toLowerCase();
  if (kind.includes('hlg')) return caps.hdr.includes('hlg');
  return caps.hdr.includes('hdr10');
}

const VIDEO_NAMES: Record<string, string> = {
  hevc: 'HEVC',
  h264: 'H.264',
  av1: 'AV1',
  vp9: 'VP9',
  mpeg4: 'MPEG-4',
  mpeg2video: 'MPEG-2',
  vc1: 'VC-1',
};

/** "HEVC 10-bit", "MPEG-4". */
export function videoName(v: PlaybackInfo['video']): string {
  if (!v) return 'this';
  const name = VIDEO_NAMES[v.codec] ?? v.codec.toUpperCase();
  return v.bitDepth && v.bitDepth > 8 ? `${name} ${v.bitDepth}-bit` : name;
}

/**
 * As the web player plans (its plan.ts), with what the phone says it decodes. Direct play needs the container, the
 * video and the chosen audio track (the default: another track goes through the server) to work as they are.
 * Otherwise the video is copied with the sound copied (remux) or converted to AAC (audio). Transcoding is what's left
 * when the phone can't decode the video, what a burned-in subtitle needs, the first thing to try for HDR on a screen
 * that can't show it and for interlaced video (the transcode deinterlaces), and the last thing to try when everything
 * else failed. Without capabilities (a build without the module) it tries everything in turn.
 */
export function plannedMethods(
  info: Pick<PlaybackInfo, 'audio' | 'canTranscode' | 'container' | 'video'>,
  caps: MediaCapabilities | null,
  {
    audioIndex = null,
    burn = null,
    quality = 'auto',
  }: { audioIndex?: number | null; burn?: string | null; quality?: Quality } = {},
): Plan {
  // A DVD's title is always transcoded (the server reads the disc into ffmpeg), its subtitles drawn by the app.
  if (info.container === 'dvd')
    return info.canTranscode ? { methods: ['transcode'] } : { methods: [], reason: 'The server needs ffmpeg to play DVDs.' };
  const transcodeOnly = (reason: string): Plan =>
    info.canTranscode ? { methods: ['transcode'] } : { methods: [], reason };
  if (burn != null) return transcodeOnly('These subtitles need transcoding, and the server has no ffmpeg to do it.');
  if (quality !== 'auto' && smallerThanSource(info, quality))
    return transcodeOnly('A smaller size needs transcoding, and the server has no ffmpeg to do it.');

  const audio = info.audio.find((a) => a.index === audioIndex) ?? info.audio.find((a) => a.isDefault) ?? info.audio[0];
  if (!caps) {
    const methods: Method[] = ['direct', audio?.copyable ? 'remux' : 'audio'];
    if (info.canTranscode) methods.push('transcode');
    return { methods };
  }
  if (info.video && !videoSupported(info.video, caps))
    return transcodeOnly(`This phone can’t play ${videoName(info.video)} video, and the server has no ffmpeg to transcode it.`);

  // Apple's players play the sound without a picture for HEVC tagged "hev1"; the server's copy is tagged "hvc1".
  const hiddenPicture = !!caps.containers && info.video?.codecTag === 'hev1';
  const container = (caps.containers ?? CONTAINERS).includes(info.container ?? '') && !hiddenPicture;
  if (!audio) return container ? { methods: ['direct'] } : transcodeOnly('This file can’t be played on this phone.');
  const methods: Method[] = [];
  const audioOk = audioSupported(audio, caps);
  if (container && audioOk && (audio.isDefault || info.audio.length === 1)) methods.push('direct');
  if (audioOk && audio.copyable) methods.push('remux');
  methods.push('audio');
  if (info.canTranscode && info.video) {
    if ((isHdr(info.video) && !showsHdr(info.video, caps)) || info.video.interlaced) methods.unshift('transcode');
    else methods.push('transcode');
  }
  return { methods };
}
