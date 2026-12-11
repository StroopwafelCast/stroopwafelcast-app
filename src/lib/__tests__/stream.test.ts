import type { PlaybackInfo } from '@/api/client';
import { plannedMethods, streamPath } from '../stream';

type Audio = PlaybackInfo['audio'][number];
const track = (codec: string, copyable: boolean, isDefault = true): Audio => ({
  index: 1,
  codec,
  channels: 2,
  language: 'en',
  label: codec,
  isDefault,
  codecString: null,
  browserSafe: copyable,
  copyable,
});

describe('plannedMethods', () => {
  it('copies AAC when the file itself fails, then converts', () => {
    expect(plannedMethods({ container: 'mkv', canTranscode: true, audio: [track('aac', true)] })).toEqual([
      'direct',
      'remux',
      'transcode',
    ]);
  });

  it('converts sound that cannot be copied', () => {
    expect(plannedMethods({ container: 'mkv', canTranscode: true, audio: [track('ac3', false)] })).toEqual([
      'direct',
      'audio',
      'transcode',
    ]);
  });

  it('has no transcode without ffmpeg, and nothing for discs', () => {
    expect(plannedMethods({ container: 'mp4', canTranscode: false, audio: [] })).toEqual(['direct', 'audio']);
    expect(plannedMethods({ container: 'dvd', canTranscode: true, audio: [] })).toEqual([]);
  });
});

describe('streamPath', () => {
  const file = '0193a5b2-0000-7000-8000-00000000000f';

  it('serves the file as it is', () => {
    expect(streamPath(file, 'direct', { session: 's1', start: 30 })).toBe(`/api/files/${file}/stream`);
  });

  it('asks for converted streams from a start', () => {
    expect(streamPath(file, 'audio', { session: 's1', start: 12.5, audio: 2 })).toBe(
      `/api/files/${file}/remux?session=s1&start=12.500&audio=2&aac=true`,
    );
    expect(streamPath(file, 'transcode', { session: 's1', box: { width: 2400, height: 1080 } })).toBe(
      `/api/files/${file}/remux?session=s1&video=transcode&box=2400x1080`,
    );
  });
});
