import type { PlaybackInfo } from '@/api/client';
import type { MediaCapabilities } from '../../../modules/media-caps';
import { downloadPlan } from '../download-plan';

type Info = Pick<PlaybackInfo, 'audio' | 'canTranscode' | 'container' | 'video'>;
type Audio = PlaybackInfo['audio'][number];
type Video = NonNullable<PlaybackInfo['video']>;

const audio = (codec: string, index: number, isDefault = index === 1): Audio => ({
  index,
  codec,
  channels: 2,
  language: 'en',
  label: codec,
  isDefault,
  codecString: null,
  browserSafe: codec === 'aac',
  copyable: codec === 'aac',
});

const video = (extra: Partial<Video> = {}): Video => ({
  index: 0,
  codec: 'h264',
  profile: null,
  bitDepth: 8,
  width: 1920,
  height: 1080,
  frameRate: 24,
  hdr: null,
  dvProfile: null,
  codecString: null,
  bitrate: null,
  interlaced: false,
  codecTag: null,
  ...extra,
});

/** A made-up phone: H.264 and HEVC up to 4K, no DTS, an SDR screen. */
const phone: MediaCapabilities = {
  video: {
    'video/avc': { maxWidth: 3840, maxHeight: 2160, profiles: [1, 2, 8], hardware: true },
    'video/hevc': { maxWidth: 3840, maxHeight: 2160, profiles: [1, 2], hardware: true },
  },
  audio: ['audio/mp4a-latm', 'audio/ac3'],
  hdr: [],
};

const info = (extra: Partial<Info> = {}): Info => ({
  container: 'mkv',
  canTranscode: true,
  video: video(),
  audio: [audio('aac', 1)],
  ...extra,
});

describe('downloadPlan', () => {
  it('takes a file the phone plays as it is', () => {
    expect(downloadPlan(info({ audio: [audio('aac', 1), audio('ac3', 2)] }), phone, 'original')).toEqual({ kind: 'file' });
  });

  it('has the server convert only the sound the phone cannot play', () => {
    expect(downloadPlan(info({ audio: [audio('aac', 1), audio('dts', 2)] }), phone, 'original')).toEqual({
      kind: 'convert',
      height: null,
      aacTracks: [2],
    });
  });

  it('transcodes a smaller size, converting that sound too', () => {
    expect(downloadPlan(info({ audio: [audio('dts', 1)] }), phone, '720')).toEqual({ kind: 'convert', height: 720, aacTracks: [1] });
  });

  it('transcodes HDR for a screen that cannot show it at its own size', () => {
    const hdr = info({ video: video({ codec: 'hevc', width: 3840, height: 2160, bitDepth: 10, hdr: 'HDR10' }) });
    expect(downloadPlan(hdr, { ...phone, video: { ...phone.video, 'video/hevc': { ...phone.video['video/hevc'], profiles: [1, 2, 0x1000] } } }, 'original')).toEqual({
      kind: 'convert',
      height: 1440,
      aacTracks: [],
    });
    expect(downloadPlan(info({ video: video({ width: 1280, height: 720, interlaced: true }) }), phone, 'original')).toEqual({
      kind: 'convert',
      height: 720,
      aacTracks: [],
    });
  });

  it('says why when it cannot', () => {
    expect(downloadPlan(info({ container: 'dvd' }), phone, 'original')).toEqual({
      kind: 'none',
      reason: 'The server needs an update to download DVDs.',
    });
    expect(downloadPlan(info({ canTranscode: false }), phone, '720').kind).toBe('none');
    expect(downloadPlan(info({ canTranscode: false, audio: [audio('dts', 1)] }), phone, 'original').kind).toBe('none');
  });
});

describe('downloadPlan for a DVD', () => {
  const disc = info({ container: 'dvd', video: video({ codec: 'mpeg2video', width: 720, height: 576, interlaced: true }), audio: [audio('ac3', 1), audio('dts', 2, false)] });

  it('transcodes its film at its own size, the sound the phone can’t play converted', () => {
    expect(downloadPlan(disc, phone, 'original', { discs: true })).toEqual({ kind: 'convert', height: 720, aacTracks: [2] });
    expect(downloadPlan(disc, phone, '480', { discs: true })).toEqual({ kind: 'convert', height: 480, aacTracks: [2] });
  });

  it('needs ffmpeg on the server', () => {
    expect(downloadPlan({ ...disc, canTranscode: false }, phone, 'original', { discs: true }).kind).toBe('none');
  });
});
