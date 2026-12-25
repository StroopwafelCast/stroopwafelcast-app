import type { LiveChannel } from '@/api/client';
import {
  afterFailure,
  behindLabel,
  dayStart,
  FAVORITES,
  FIRST_TRY,
  groupsOf,
  guideDays,
  inGroup,
  initials,
  inWindow,
  neighbour,
  newestSegment,
  onNow,
  programmeEpisode,
  programmeProgress,
  resolveLink,
  segmentsOf,
  subtitlesOf,
  type Tries,
  variantOf,
  windowOf,
} from '@/lib/live';

const channel = (id: string, over: Partial<LiveChannel> = {}): LiveChannel => ({
  id,
  number: null,
  name: `Channel ${id}`,
  group: null,
  logo: null,
  hasGuide: false,
  kind: 'Hls',
  now: null,
  next: null,
  source: 'Playlist',
  favorite: false,
  recording: false,
  ...over,
});
const programme = (title: string) => ({
  id: 1,
  title,
  subTitle: null,
  start: '2030-01-01T10:00:00Z',
  end: '2030-01-01T11:00:00Z',
  season: null,
  episode: null,
  hasImage: false,
  recording: null,
  series: null,
});

describe('channels', () => {
  const channels = [
    channel('a', { group: 'News' }),
    channel('b', { group: 'Sport', favorite: true, now: programme('Match') }),
    channel('c', { group: 'News', now: programme('Weather') }),
  ];

  it('filters by group and favourites', () => {
    expect(groupsOf(channels)).toEqual(['News', 'Sport']);
    expect(inGroup(channels, undefined)).toHaveLength(3);
    expect(inGroup(channels, 'News').map((c) => c.id)).toEqual(['a', 'c']);
    expect(inGroup(channels, FAVORITES).map((c) => c.id)).toEqual(['b']);
  });

  it('goes to the next channel, around the ends', () => {
    expect(neighbour(channels, 'c', 1)?.id).toBe('a');
    expect(neighbour(channels, 'a', -1)?.id).toBe('c');
    expect(neighbour([channels[0]], 'a', 1)).toBeNull();
    // A channel that isn't in the group: the group's first.
    expect(neighbour(inGroup(channels, 'Sport'), 'a', 1)?.id).toBe('b');
    expect(neighbour([], 'a', 1)).toBeNull();
  });

  it('puts favourites first in what is on now', () => {
    expect(onNow([channels[0], channels[2], channels[1]]).map((c) => c.id)).toEqual(['b', 'c']);
  });

  it('describes a programme', () => {
    expect(programmeProgress(programme('x'), Date.parse('2030-01-01T10:15:00Z'))).toBe(0.25);
    expect(programmeProgress(programme('x'), Date.parse('2030-01-01T12:00:00Z'))).toBe(1);
    expect(programmeEpisode({ season: 1, episode: 4, subTitle: 'The storm' })).toBe('S01E04 · The storm');
    expect(programmeEpisode({ subTitle: 'The storm' })).toBe('The storm');
    expect(initials('RTV Voorbeeld')).toBe('RV');
    expect(initials('één')).toBe('ÉÉ');
  });
});

describe('days of the guide', () => {
  it('counts up to the last day with programmes', () => {
    const now = new Date(2030, 0, 1, 20, 0).getTime();
    expect(guideDays(now, null)).toBe(1);
    expect(guideDays(now, new Date(2030, 0, 2).toISOString())).toBe(1);
    expect(guideDays(now, new Date(2030, 0, 3, 5, 0).toISOString())).toBe(3);
    expect(guideDays(now, new Date(2031, 0, 1).toISOString())).toBe(14);
    expect(dayStart(now, 31).getMonth()).toBe(1);
  });
});

describe('a stream that fails', () => {
  const run = (tries: Tries, undecodable: boolean) => {
    const steps: string[] = [];
    for (let next = afterFailure(tries, undecodable); next; next = afterFailure(next.tries, undecodable))
      steps.push(`${next.convert ? 'converted' : 'again'} ${next.delay}`);
    return steps;
  };

  it('asks once more before the first picture', () => {
    expect(run(FIRST_TRY, false)).toEqual(['again 0']);
    expect(run({ ...FIRST_TRY, converted: true }, true)).toEqual(['again 0']);
  });

  it('asks for a conversion only when the phone cannot play the stream', () => {
    expect(run(FIRST_TRY, true)).toEqual(['converted 0', 'converted 0']);
  });

  it('starts a stream that broke off again a few times', () => {
    expect(run({ ...FIRST_TRY, played: true }, true)).toEqual(['again 2000', 'again 5000', 'again 10000']);
  });
});

describe('the window', () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-TARGETDURATION:2',
    '#EXTINF:2.000000,',
    '#EXT-X-PROGRAM-DATE-TIME:2030-01-01T10:00:00.000+0000',
    'x-5.ts?viewer=1',
    '#EXTINF:1.500000,',
    'x-6.ts?viewer=1',
    '#EXT-X-DISCONTINUITY',
    '#EXTINF:2.000000,',
    '#EXT-X-PROGRAM-DATE-TIME:2030-01-01T11:00:10.000+0100',
    'x-7.ts?viewer=1',
    '',
  ].join('\n');
  const at = (time: string) => Date.parse(`2030-01-01T${time}Z`);

  it('runs from the first segment to the end of the last, over a break', () => {
    expect(windowOf(playlist)).toEqual({ start: at('10:00:00'), end: at('10:00:12') });
    // Android's player counts on from the first date.
    expect(windowOf(playlist, true)).toEqual({ start: at('10:00:00'), end: at('10:00:05.5') });
    expect(segmentsOf(playlist).map((s) => [s.link, s.start])).toEqual([
      ['x-5.ts?viewer=1', at('10:00:00')],
      ['x-6.ts?viewer=1', at('10:00:02')],
      ['x-7.ts?viewer=1', at('10:00:10')],
    ]);
    expect(windowOf(`${playlist}#EXT-X-ENDLIST\n`)).toBeNull();
    expect(windowOf('#EXTM3U\n#EXTINF:2,\na.ts\n')).toBeNull();
  });

  it('keeps a jump inside', () => {
    const window = { start: 100_000, end: 200_000 };
    expect(inWindow(0, window)).toBe(120_000);
    expect(inWindow(150_000, window)).toBe(150_000);
    expect(inWindow(500_000, window)).toBe(200_000);
    expect(inWindow(500_000, window, 192_000)).toBe(192_000);
    // A window of a few seconds keeps a quarter.
    expect(inWindow(0, { start: 100_000, end: 108_000 })).toBe(102_000);
    expect(behindLabel(750_000)).toBe('−12:30');
  });

  it('finds the playlist behind a master', () => {
    const master = '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Dutch",URI="s.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1\nindex.m3u8\n';
    expect(variantOf(master)).toBe('index.m3u8');
    expect(subtitlesOf(master)).toEqual({ link: 's.m3u8', name: 'Dutch' });
    expect(subtitlesOf(playlist)).toBeNull();
    expect(variantOf(playlist)).toBeNull();
    expect(newestSegment(playlist)).toBe('x-7.ts?viewer=1');
    expect(newestSegment('#EXTM3U\n')).toBeNull();
    const base = 'http://server.test:8096/api/proxy/token/master.m3u8?viewer=1';
    expect(resolveLink(base, 'index.m3u8')).toBe('http://server.test:8096/api/proxy/token/index.m3u8');
    expect(resolveLink(base, '/api/x.m3u8')).toBe('http://server.test:8096/api/x.m3u8');
    expect(resolveLink(base, 'https://other.test/x.m3u8')).toBe('https://other.test/x.m3u8');
  });
});
