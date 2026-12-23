import { clock, episodeLabel, runtime, secondsToTicks, ticksToSeconds } from '../format';

it('converts ticks', () => {
  expect(ticksToSeconds(15_000_000)).toBe(1.5);
  expect(ticksToSeconds(null)).toBe(0);
  expect(secondsToTicks(2.25)).toBe(22_500_000);
});

it('writes clock times', () => {
  expect(clock(0)).toBe('0:00');
  expect(clock(309.9)).toBe('5:09');
  expect(clock(3909)).toBe('1:05:09');
});

it('writes runtimes', () => {
  expect(runtime(secondsToTicks(47 * 60))).toBe('47 min');
  expect(runtime(secondsToTicks(112 * 60))).toBe('1 h 52 min');
  expect(runtime(0)).toBeNull();
});

it('labels episodes', () => {
  expect(episodeLabel({ seasonNumber: 1, episodeNumber: 2 })).toBe('S1:E2');
  expect(episodeLabel({ seasonNumber: 2, episodeNumber: 3, episodeNumberEnd: 4 })).toBe('S2:E3–4');
  expect(episodeLabel({ episodeNumber: 7 })).toBe('E7');
  expect(episodeLabel({ seasonNumber: 1 })).toBeNull();
});
