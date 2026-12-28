/**
 * When a song counts as played (once per play), as on the web: after half of it or 4 minutes of listening, whichever
 * comes first. Listening is time actually played (seeking ahead doesn't count), as Last.fm counts.
 */

/** Seconds of listening that always count. */
export const COUNT_AFTER = 240;

export function counts(listened: number, duration: number): boolean {
  if (!(duration > 0)) return listened >= COUNT_AFTER;
  return listened >= Math.min(duration / 2, COUNT_AFTER);
}

/** Adds the time between two positions to what's been listened, when it looks like playing: a seek adds nothing. */
export function listenedMore(listened: number, from: number, to: number): number {
  const step = to - from;
  return step > 0 && step <= 2 ? listened + step : listened;
}
