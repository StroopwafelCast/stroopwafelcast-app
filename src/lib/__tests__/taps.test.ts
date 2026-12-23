import { sideOf, stepFrom, tapAction } from '../taps';

it('splits the screen in thirds', () => {
  expect(sideOf(10, 900)).toBe(-1);
  expect(sideOf(450, 900)).toBe(0);
  expect(sideOf(890, 900)).toBe(1);
  expect(sideOf(10, 0)).toBe(0);
});

it('steps on from the streak’s target, within the film', () => {
  expect(stepFrom(null, 100, 1, 600)).toBe(110);
  expect(stepFrom(110, 104, 1, 600)).toBe(120);
  expect(stepFrom(null, 4, -1, 600)).toBe(0);
  expect(stepFrom(595, 590, 1, 600)).toBe(599);
});

it('decides what a tap does', () => {
  expect(tapAction(0, null, false)).toBe('toggle');
  expect(tapAction(0, 1, true)).toBe('toggle');
  expect(tapAction(1, null, false)).toBe('wait');
  expect(tapAction(1, 1, false)).toBe('step');
  expect(tapAction(-1, 1, false)).toBe('flush-wait');
  expect(tapAction(-1, null, true)).toBe('step');
});
