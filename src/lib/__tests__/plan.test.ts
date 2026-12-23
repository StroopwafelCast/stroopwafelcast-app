import type { PlaybackInfo } from '@/api/client';
import { IPHONE, type MediaCapabilities } from '../../../modules/media-caps';
import { plannedMethods, qualityChoices, videoSupported } from '../plan';

type Info = Pick<PlaybackInfo, 'audio' | 'canTranscode' | 'container' | 'video'>;
type Audio = PlaybackInfo['audio'][number];
type Video = NonNullable<PlaybackInfo['video']>;

const audio = (codec: string, { index = 1, isDefault = true, copyable = codec === 'aac' } = {}): Audio => ({
  index,
  codec,
  channels: 2,
  language: 'en',
  label: codec,
  isDefault,
  codecString: null,
  browserSafe: copyable,
  copyable,
});

const video = (codec: string, extra: Partial<Video> = {}): Video => ({
  index: 0,
  codec,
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

/** A made-up phone: H.264 and HEVC (Main 10 too) up to 4K, no AC-3, an SDR screen. */
const phone: MediaCapabilities = {
  video: {
    'video/avc': { maxWidth: 3840, maxHeight: 2160, profiles: [1, 2, 8], hardware: true },
    'video/hevc': { maxWidth: 3840, maxHeight: 2160, profiles: [1, 2], hardware: true },
  },
  audio: ['audio/mp4a-latm', 'audio/mpeg', 'audio/opus', 'audio/flac'],
  hdr: [],
};

const info = (extra: Partial<Info> = {}): Info => ({
  container: 'mkv',
  canTranscode: true,
  video: video('h264'),
  audio: [audio('aac')],
  ...extra,
});

describe('plannedMethods', () => {
  it('plays what the phone decodes as it is first', () => {
    expect(plannedMethods(info(), phone).methods).toEqual(['direct', 'remux', 'audio', 'transcode']);
  });

  it('converts sound the phone has no decoder for', () => {
    expect(plannedMethods(info({ audio: [audio('ac3')] }), phone).methods).toEqual(['audio', 'transcode']);
    const withAc3 = { ...phone, audio: [...phone.audio, 'audio/ac3'] };
    expect(plannedMethods(info({ audio: [audio('ac3')] }), withAc3).methods).toEqual(['direct', 'audio', 'transcode']);
  });

  it('goes through the server for a track that is not the default', () => {
    const tracks = [audio('aac', { index: 1 }), audio('aac', { index: 2, isDefault: false })];
    expect(plannedMethods(info({ audio: tracks }), phone, { audioIndex: 2 }).methods).toEqual([
      'remux',
      'audio',
      'transcode',
    ]);
  });

  it('transcodes video the phone cannot decode, or says why it cannot', () => {
    expect(plannedMethods(info({ video: video('vc1') }), phone).methods).toEqual(['transcode']);
    const plan = plannedMethods(info({ video: video('av1'), canTranscode: false }), phone);
    expect(plan.methods).toEqual([]);
    expect(plan.reason).toContain('AV1');
  });

  it('transcodes first for HDR on an SDR screen and for interlaced video', () => {
    const hdr = info({ video: video('hevc', { bitDepth: 10, hdr: 'HDR10' }) });
    expect(plannedMethods(hdr, phone).methods[0]).toBe('transcode');
    expect(plannedMethods(hdr, { ...phone, hdr: ['hdr10'] }).methods[0]).toBe('direct');
    expect(plannedMethods(info({ video: video('h264', { interlaced: true }) }), phone).methods[0]).toBe('transcode');
  });

  it('transcodes only for burned-in subtitles', () => {
    expect(plannedMethods(info(), phone, { burn: 'e3' }).methods).toEqual(['transcode']);
  });

  it('always transcodes a DVD’s title, and needs ffmpeg for it', () => {
    const disc = info({ container: 'dvd', video: video('mpeg2video', { width: 720, height: 576 }) });
    expect(plannedMethods(disc, phone).methods).toEqual(['transcode']);
    expect(plannedMethods(disc, null).methods).toEqual(['transcode']);
    expect(plannedMethods({ ...disc, canTranscode: false }, phone)).toEqual({
      methods: [],
      reason: 'The server needs ffmpeg to play DVDs.',
    });
  });

  it('transcodes for a size smaller than the source only', () => {
    expect(plannedMethods(info(), phone, { quality: '720' }).methods).toEqual(['transcode']);
    expect(plannedMethods(info(), phone, { quality: '1440' }).methods[0]).toBe('direct');
  });

  it('tries everything in turn without capabilities', () => {
    expect(plannedMethods(info({ audio: [audio('ac3')] }), null).methods).toEqual(['direct', 'audio', 'transcode']);
  });
});

describe('videoSupported', () => {
  it('checks the size and the bit depth', () => {
    expect(videoSupported(video('hevc', { bitDepth: 10 }), phone)).toBe(true);
    expect(videoSupported(video('h264', { bitDepth: 10 }), phone)).toBe(false);
    expect(videoSupported(video('h264', { width: 7680, height: 4320 }), phone)).toBe(false);
    expect(videoSupported(video('h264', { width: 1080, height: 1920 }), phone)).toBe(true);
    expect(videoSupported(video('hevc', { dvProfile: 5 }), phone)).toBe(false);
  });
});

describe('qualityChoices', () => {
  it('offers the sizes below the source, and none without ffmpeg', () => {
    expect(qualityChoices(info())).toEqual(['720', '480']);
    expect(qualityChoices(info({ video: video('hevc', { width: 3840, height: 1600 }) }))).toEqual(['1440', '1080', '720', '480']);
    expect(qualityChoices(info({ canTranscode: false }))).toEqual([]);
  });
});

describe('plannedMethods on an iPhone', () => {
  it('never plays MKV as it is', () => {
    expect(plannedMethods(info(), IPHONE).methods).toEqual(['remux', 'audio', 'transcode']);
    expect(plannedMethods(info({ container: 'mp4' }), IPHONE).methods).toEqual(['direct', 'remux', 'audio', 'transcode']);
  });

  it('copies HEVC in 10 bits and HDR, and converts what AVPlayer has no decoder for', () => {
    const hdr = video('hevc', { bitDepth: 10, hdr: 'HDR10', width: 3840, height: 2160 });
    expect(plannedMethods(info({ video: hdr, audio: [audio('ac3')] }), IPHONE).methods).toEqual(['audio', 'transcode']);
    expect(plannedMethods(info({ video: video('av1') }), IPHONE).methods).toEqual(['transcode']);
    expect(plannedMethods(info({ video: video('h264', { bitDepth: 10 }) }), IPHONE).methods).toEqual(['transcode']);
  });

  it('has HEVC tagged hev1 copied, which AVPlayer shows no picture for', () => {
    const tagged = (codecTag: string) => info({ container: 'mp4', video: video('hevc', { codecTag }) });
    expect(plannedMethods(tagged('hev1'), IPHONE).methods).toEqual(['remux', 'audio', 'transcode']);
    expect(plannedMethods(tagged('hvc1'), IPHONE).methods[0]).toBe('direct');
    expect(plannedMethods(tagged('hev1'), phone).methods[0]).toBe('direct');
  });
});
