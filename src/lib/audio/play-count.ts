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

type End = { playing: boolean; isBuffering: boolean; didJustFinish: boolean; currentTime: number; duration: number };

/**
 * Whether the queue has played to its end. Android also says it finished when the playlist is emptied for another song,
 * so a player that plays undoes it.
 */
export function playedOut(was: boolean, status: End, lastSong: boolean): boolean {
  if (status.didJustFinish) return true;
  if (status.playing) return false;
  const atEnd = !status.isBuffering && status.duration > 0 && status.currentTime >= status.duration - 0.3;
  return was || (atEnd && lastSong);
}
