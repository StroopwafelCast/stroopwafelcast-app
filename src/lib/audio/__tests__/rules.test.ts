import { needsConversion } from '../codecs';
import { counts, listenedMore, playedOut } from '../play-count';

test('a song counts after half of it, or 4 minutes', () => {
  expect(counts(99, 200)).toBe(false);
  expect(counts(100, 200)).toBe(true);
  expect(counts(240, 3600)).toBe(true);
  expect(counts(100, 0)).toBe(false);
});

test('a seek is not listening', () => {
  expect(listenedMore(10, 20, 20.5)).toBe(10.5);
  expect(listenedMore(10, 20, 90)).toBe(10);
  expect(listenedMore(10, 90, 20)).toBe(10);
});

test('each phone gets what it opens as it is, and the rest converted', () => {
  expect(needsConversion({ container: 'mp3', codec: 'mp3' }, 'android')).toBe(false);
  expect(needsConversion({ container: 'opus', codec: 'opus' }, 'android')).toBe(false);
  expect(needsConversion({ container: 'opus', codec: 'opus' }, 'ios')).toBe(true);
  expect(needsConversion({ container: 'm4a', codec: 'alac' }, 'android')).toBe(true);
  expect(needsConversion({ container: 'm4a', codec: 'alac' }, 'ios')).toBe(false);
  expect(needsConversion({ container: 'wma', codec: 'wmav2' }, 'ios')).toBe(true);
  expect(needsConversion({ container: 'wav', codec: 'pcm_s16le' }, 'ios')).toBe(false);
  expect(needsConversion({ container: null, codec: null }, 'ios')).toBe(false);
});

test('the queue has ended after its last song, until something plays again', () => {
  const at = (currentTime: number, playing: boolean, didJustFinish = false) => ({ currentTime, playing, didJustFinish, isBuffering: false, duration: 30 });
  expect(playedOut(false, at(12, false), true)).toBe(false);
  expect(playedOut(false, at(30, false), true)).toBe(true);
  expect(playedOut(false, at(30, false), false)).toBe(false);
  expect(playedOut(true, at(0, false), true)).toBe(true);
  // Emptying the playlist for another song also says finished.
  const emptied = playedOut(false, at(0, false, true), true);
  expect(playedOut(emptied, at(0.5, true), true)).toBe(false);
});
