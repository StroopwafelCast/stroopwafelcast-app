/** How long a tap on a side waits for a second one. */
export const DOUBLE_TAP_MS = 200;
/** A streak of double-tap seeking lasts this long after its last tap. */
export const STREAK_MS = 700;
/** Each tap of a streak goes this far. */
export const TAP_STEP = 10;

export type Side = -1 | 0 | 1;

/** The third of the screen a tap is in: −1 left (back), 1 right (forward), 0 the middle. */
export function sideOf(x: number, width: number): Side {
  if (width <= 0) return 0;
  return x < width / 3 ? -1 : x > (width * 2) / 3 ? 1 : 0;
}

/** Where a streak's next tap goes: on from its target (or the position, at its start), within the film. */
export function stepFrom(target: number | null, position: number, side: -1 | 1, duration: number) {
  return Math.min(Math.max(0, (target ?? position) + side * TAP_STEP), Math.max(0, duration - 1));
}

/**
 * What a tap does. The middle toggles the controls at once. A side waits for a second tap there (`wait`), which steps
 * (`step`); in a streak every tap on a side steps at once. A tap on the other side while one waits lets the waiting
 * one toggle (`flush`) and then waits itself.
 */
export function tapAction(side: Side, pending: Side | null, streak: boolean): 'toggle' | 'step' | 'wait' | 'flush-wait' {
  if (side === 0) return 'toggle';
  if (streak || pending === side) return 'step';
  return pending == null ? 'wait' : 'flush-wait';
}
