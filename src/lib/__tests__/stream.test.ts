import { inStream, streamPath, streamQuery } from '../stream';

describe('streamPath', () => {
  const file = '0193a5b2-0000-7000-8000-00000000000f';

  it('serves the file as it is', () => {
    expect(streamPath(file, 'direct', { session: 's1', start: 30 })).toBe(`/api/files/${file}/stream`);
  });

  it('asks for converted streams from a start', () => {
    expect(streamPath(file, 'audio', { session: 's1', start: 12.5, audio: 2 })).toBe(
      `/api/files/${file}/remux?session=s1&start=12.5&audio=2&aac=true`,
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

  it('asks for a Blu-ray’s extra in a copy too', () => {
    expect(streamPath(file, 'remux', { session: 's1', start: 4, title: '0:121' })).toBe(
      `/api/files/${file}/remux?session=s1&start=4&title=0%3A121`,
    );
  });

  it('asks for a DVD’s title, and its angle past the first', () => {
    expect(streamPath(file, 'transcode', { session: 's1', quality: '480', title: '1:3', angle: 1 })).toBe(
      `/api/files/${file}/remux?session=s1&video=transcode&quality=480&title=1%3A3`,
    );
    expect(streamPath(file, 'transcode', { session: 's1', quality: '480', title: '2:1', angle: 2 })).toBe(
      `/api/files/${file}/remux?session=s1&video=transcode&quality=480&title=2%3A1&angle=2`,
    );
  });
});

describe('streamQuery', () => {
  it('asks an HLS stream for the same as the MP4', () => {
    expect(streamQuery('audio', { session: 's1', start: 12.34567, audio: 2, quality: '720', burn: 'e4' })).toEqual({
      session: 's1',
      start: 12.346,
      audio: 2,
      aac: true,
    });
  });
});

describe('inStream', () => {
  it('jumps in what the player has loaded and the server keeps', () => {
    const stream = { offset: 600, reached: 150 };
    expect(inStream(700, stream)).toBe(true);
    expect(inStream(749, stream)).toBe(true);
    expect(inStream(650, stream)).toBe(true);
    expect(inStream(749.5, stream)).toBe(false); // at the edge of what is loaded
    expect(inStream(649, stream)).toBe(false); // the server may have deleted it
  });

  it('does not go before the start of the stream, or into one that has loaded nothing', () => {
    expect(inStream(600, { offset: 600, reached: 20 })).toBe(true);
    expect(inStream(599.9, { offset: 600, reached: 20 })).toBe(false);
    expect(inStream(600, { offset: 600, reached: 0 })).toBe(false);
  });
});
