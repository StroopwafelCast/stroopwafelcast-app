import { useEffect, useRef, useState } from 'react';
import type { GestureResponderEvent } from 'react-native';

import { DOUBLE_TAP_MS, type Side, sideOf, STREAK_MS, stepFrom, tapAction } from '@/lib/taps';

/**
 * Taps on the picture. The middle third shows or hides the controls at once. A double tap on the left or right third
 * goes 10 s back or forward and starts a streak in which every tap on a side goes 10 s more, until 700 ms after the
 * last; so a single tap on a side waits 200 ms for a second one before it shows or hides the controls, and a double
 * tap leaves them as they are. `streak` is the side last tapped and how far the streak has gone, for a label on that
 * side. `immediate`: each step seeks at once (the file as it is); otherwise only
 * where the streak ends is sought (a converted stream starts again for every seek).
 */
export function useTapSeek({
  width,
  duration,
  position,
  immediate,
  toggle,
  onStep,
  seek,
}: {
  width: number;
  duration: number;
  position: () => number;
  immediate: boolean;
  toggle: () => void;
  onStep: () => void;
  seek: (seconds: number) => void;
}) {
  const [streak, setStreak] = useState<{ side: -1 | 1; seconds: number } | null>(null);
  const latest = useRef({ target: null as number | null, from: 0, immediate, toggle, onStep, seek });
  useEffect(() => {
    Object.assign(latest.current, { immediate, toggle, onStep, seek });
  });
  const pending = useRef<{ side: Side; timer: ReturnType<typeof setTimeout> } | null>(null);
  const ends = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(pending.current?.timer);
      clearTimeout(ends.current);
    },
    [],
  );

  const flush = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    latest.current.toggle();
  };
  const step = (side: -1 | 1) => {
    const l = latest.current;
    if (l.target == null) l.from = position();
    const t = stepFrom(l.target, l.from, side, duration);
    l.target = t;
    setStreak({ side, seconds: Math.round(Math.abs(t - l.from)) });
    l.onStep();
    if (l.immediate) l.seek(t);
    clearTimeout(ends.current);
    ends.current = setTimeout(() => {
      const end = l.target;
      l.target = null;
      setStreak(null);
      if (!l.immediate && end != null) l.seek(end);
    }, STREAK_MS);
  };

  const onPress = (e: GestureResponderEvent) => {
    const side = sideOf(e.nativeEvent.pageX, width);
    const action = tapAction(side, pending.current?.side ?? null, latest.current.target != null);
    if (action === 'toggle') {
      flush();
      latest.current.toggle();
    } else if (action === 'step') {
      clearTimeout(pending.current?.timer);
      pending.current = null;
      step(side as -1 | 1);
    } else {
      if (action === 'flush-wait') flush();
      pending.current = {
        side,
        timer: setTimeout(() => {
          pending.current = null;
          latest.current.toggle();
        }, DOUBLE_TAP_MS),
      };
    }
  };

  return { streak, onPress };
}
