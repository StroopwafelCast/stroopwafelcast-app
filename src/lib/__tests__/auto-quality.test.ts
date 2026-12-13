import type { PlaybackInfo } from '@/api/client';
import {
  BufferTrend,
  capped,
  higherLevel,
  ladder,
  type Level,
  lowerLevel,
  needsSpeedTest,
  readRemembered,
  REMEMBER_FOR,
  REMEMBER_NETWORKS,
  rememberedText,
  speedFromRate,
  startLevel,
  tooSlow,
  upHold,
} from '../auto-quality';

const Mbps = 1_000_000;
const film = (width: number, height: number, bitrate: number, canTranscode = true) =>
  ({ video: { width, height, bitrate }, canTranscode }) as unknown as PlaybackInfo;

const levels: Level[] = [
  { quality: 'auto', bitrate: 18 * Mbps },
  { quality: '1080', bitrate: 10 * Mbps },
  { quality: '720', bitrate: 5 * Mbps },
  { quality: '480', bitrate: 2 * Mbps },
];

describe('ladder', () => {
  it("is Auto's own stream, then the sizes smaller than the film", () => {
    expect(ladder(film(3840, 2080, 14 * Mbps))).toEqual([
      { quality: 'auto', bitrate: 14 * Mbps * 1.3 },
      { quality: '1440', bitrate: 16 * Mbps },
      { quality: '1080', bitrate: 10 * Mbps },
      { quality: '720', bitrate: 5 * Mbps },
      { quality: '480', bitrate: 2 * Mbps },
    ]);
  });

  it('leaves out sizes larger than the screen, and sizes that need as much as the film', () => {
    expect(ladder(film(3840, 2080, 14 * Mbps), [2400, 1080]).map((l) => l.quality)).toEqual(['auto', '1080', '720', '480']);
    expect(ladder(film(1920, 1080, 3 * Mbps)).map((l) => l.quality)).toEqual(['auto', '480']);
  });

  it('has nothing below a small film, or without ffmpeg on the server', () => {
    expect(ladder(film(854, 480, Mbps)).map((l) => l.quality)).toEqual(['auto']);
    expect(ladder(film(3840, 2080, 14 * Mbps, false)).map((l) => l.quality)).toEqual(['auto']);
  });
});

describe('capped', () => {
  const big = film(1920, 1080, 12 * Mbps);
  it('keeps a larger film to the limit on mobile data', () => {
    expect(capped(ladder(big), big, '720').map((l) => l.quality)).toEqual(['720', '480']);
    expect(capped(ladder(big), big, '480').map((l) => l.quality)).toEqual(['480']);
  });

  it('plays a film no larger than the limit as it is', () => {
    const small = film(1280, 720, 3 * Mbps);
    expect(capped(ladder(small), small, '720').map((l) => l.quality)).toEqual(['auto', '480']);
  });

  it('leaves the ladder without a limit, or with nothing smaller to go to', () => {
    expect(capped(ladder(big), big, null)).toEqual(ladder(big));
    const noFfmpeg = film(1920, 1080, 12 * Mbps, false);
    expect(capped(ladder(noFfmpeg), noFfmpeg, '720').map((l) => l.quality)).toEqual(['auto']);
  });
});

describe('lowerLevel', () => {
  it('picks the best size within 70 % of the speed, always at least one step down', () => {
    expect(lowerLevel(levels, 'auto', 9 * Mbps)?.quality).toBe('720');
    expect(lowerLevel(levels, '1080', 30 * Mbps)?.quality).toBe('720');
  });

  it('goes one step down without a speed, to the bottom when nothing fits, and nowhere from the bottom', () => {
    expect(lowerLevel(levels, 'auto', null)?.quality).toBe('1080');
    expect(lowerLevel(levels, 'auto', 1 * Mbps)?.quality).toBe('480');
    expect(lowerLevel(levels, '480', 1 * Mbps)).toBeNull();
  });
});

describe('higherLevel', () => {
  it('climbs to the best level within 60 % of the speed', () => {
    expect(higherLevel(levels, '480', 20 * Mbps)?.quality).toBe('1080');
    expect(higherLevel(levels, '480', 40 * Mbps)?.quality).toBe('auto');
  });

  it('stays when nothing above fits, without a speed, and at the top', () => {
    expect(higherLevel(levels, '720', 9 * Mbps)).toBeNull();
    expect(higherLevel(levels, '480', null)).toBeNull();
    expect(higherLevel(levels, 'auto', 100 * Mbps)).toBeNull();
  });
});

describe('startLevel and needsSpeedTest', () => {
  it('starts at the top when it fits or no speed is known, else the best size within 70 %', () => {
    expect(startLevel(levels, 40 * Mbps).quality).toBe('auto');
    expect(startLevel(levels, null).quality).toBe('auto');
    expect(startLevel(levels, 20 * Mbps).quality).toBe('1080');
    expect(startLevel(levels, 1 * Mbps).quality).toBe('480');
  });

  it('tests when nothing is remembered or the remembered speed says lower, never with nothing to choose', () => {
    expect(needsSpeedTest(levels, null)).toBe(true);
    expect(needsSpeedTest(levels, 40 * Mbps)).toBe(false);
    expect(needsSpeedTest(levels, 3 * Mbps)).toBe(true);
    expect(needsSpeedTest([levels[0]], null)).toBe(false);
  });
});

it('waits longer to climb after each drop', () => {
  expect(upHold(0)).toBe(0);
  expect(upHold(1)).toBe(30_000);
  expect(upHold(2)).toBe(60_000);
  expect(upHold(20)).toBe(600_000);
});

describe('remembered speeds', () => {
  const now = Date.UTC(2026, 10, 12);
  const home = '192.0.2.0/24';
  const away = '198.51.100.0/24';

  it("keeps each network's own speed", () => {
    let text = rememberedText(null, home, 50 * Mbps, now - 2000);
    text = rememberedText(text, away, 3 * Mbps, now - 1000);
    expect(readRemembered(text, home, now)).toBe(50 * Mbps);
    expect(readRemembered(text, away, now)).toBe(3 * Mbps);
    expect(readRemembered(text, '203.0.113.0/24', now)).toBeNull();
  });

  it(`keeps the ${REMEMBER_NETWORKS} most recent networks and forgets old ones`, () => {
    let text: string | null = null;
    for (let i = 0; i <= REMEMBER_NETWORKS; i++) text = rememberedText(text, `10.0.${i}.0/24`, (i + 1) * Mbps, now - 10_000 + i);
    expect(readRemembered(text, '10.0.0.0/24', now)).toBeNull();
    expect(readRemembered(text, '10.0.1.0/24', now)).toBe(2 * Mbps);
    expect(readRemembered(rememberedText(null, home, 3 * Mbps, now - REMEMBER_FOR - 1), home, now)).toBeNull();
  });

  it('ignores junk', () => {
    expect(readRemembered(null, home, now)).toBeNull();
    expect(readRemembered('{', home, now)).toBeNull();
    expect(readRemembered('[1]', home, now)).toBeNull();
    expect(readRemembered(`{"${home}":{"bps":"fast","at":1}}`, home, now)).toBeNull();
  });
});

describe('BufferTrend', () => {
  it('says how many seconds of film arrive per second while the buffer fills', () => {
    const trend = new BufferTrend();
    // Half real time: 0.5 s of film a second, the playhead catching up.
    for (let s = 0; s <= 6; s++) trend.add(s * 1000, 10 + s * 0.5, 5 + s);
    expect(trend.rate()).toBeCloseTo(0.5);
  });

  it('says nothing before 5 s of readings, or while the buffer is full', () => {
    const trend = new BufferTrend();
    for (let s = 0; s <= 3; s++) trend.add(s * 1000, 10 + s, 5 + s);
    expect(trend.rate()).toBeNull();
    for (let s = 4; s <= 10; s++) trend.add(s * 1000, 40 + s, 5 + s); // 30 s ahead: not loading
    expect(trend.rate()).toBeNull();
  });

  it('starts over after a reset or an unknown buffer', () => {
    const trend = new BufferTrend();
    for (let s = 0; s <= 6; s++) trend.add(s * 1000, 10 + s, 5 + s);
    trend.add(7000, -1, 12);
    expect(trend.rate()).toBeNull();
  });
});

describe('tooSlow', () => {
  it('is a stall, or little buffered with the film arriving at about real time', () => {
    expect(tooSlow({ stalled: true, ahead: 30, rate: null })).toBe(true);
    expect(tooSlow({ stalled: false, ahead: 5, rate: 0.9 })).toBe(true);
    expect(tooSlow({ stalled: false, ahead: 12, rate: 0.9 })).toBe(false);
    expect(tooSlow({ stalled: false, ahead: 5, rate: 2 })).toBe(false);
    expect(tooSlow({ stalled: false, ahead: 5, rate: null })).toBe(false);
  });
});

it('turns the buffer rate into a speed for a stream of known bitrate', () => {
  expect(speedFromRate(0.5, 10 * Mbps)).toBe(5 * Mbps);
  expect(speedFromRate(null, 10 * Mbps)).toBeNull();
  expect(speedFromRate(0.5, Infinity)).toBeNull();
});
