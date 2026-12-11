import { streamPath } from '../stream';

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

  it('asks for a chosen size instead of the screen, and burns in picture subtitles', () => {
    expect(
      streamPath(file, 'transcode', { session: 's1', box: { width: 2400, height: 1080 }, quality: '720', burn: 'e4' }),
    ).toBe(`/api/files/${file}/remux?session=s1&video=transcode&quality=720&burn=e4`);
  });
});
