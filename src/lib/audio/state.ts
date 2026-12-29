import { useSyncExternalStore } from 'react';

import type { Schemas } from '@/api/client';
import { current, emptyQueue, type Queue } from './queue';

export type Track = Schemas['TrackSummary'];
export type Station = Schemas['RadioStationSummary'];
export type Mode = 'music' | 'radio';

/** What the bar and Now playing show. The radio and the queue each stay as they were while the other one plays. */
export type AudioState = {
  /** Which of the two the bar shows; null before anything has played, and after signing out. */
  mode: Mode | null;
  playing: boolean;
  /** Asked to play, and no sound yet. */
  loading: boolean;
  error: string | null;
  queue: Queue<Track>;
  station: Station | null;
  /** What the station says is on. */
  nowText: string | null;
};

/** Where the song is (s): apart, because it changes twice a second and few places show it. */
export type Position = { position: number; duration: number };

const EMPTY: AudioState = { mode: null, playing: false, loading: false, error: null, queue: emptyQueue(), station: null, nowText: null };
const START: Position = { position: 0, duration: 0 };

function createStore<T extends object>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    get: () => value,
    set(next: Partial<T>) {
      if ((Object.keys(next) as (keyof T)[]).every((key) => Object.is(value[key], next[key]))) return;
      value = { ...value, ...next };
      listeners.forEach((listener) => listener());
    },
    use: () => useSyncExternalStore(subscribe, () => value),
  };
}

export const audio = createStore<AudioState>(EMPTY);
export const position = createStore<Position>(START);

export const useAudio = audio.use;
export const usePosition = position.use;

/** The song that plays or is paused, whatever the radio does. */
export const playingTrack = (state: AudioState): Track | null => (state.mode === 'music' ? (current(state.queue)?.track ?? null) : null);

const quiet: Partial<Record<Mode, () => void>> = {};

/** How a player falls silent when the other one starts. */
export function yields(mode: Mode, stop: () => void) {
  quiet[mode] = stop;
}

/** One of the two plays at a time: this one from now on. */
export function takeOver(mode: Mode) {
  quiet[mode === 'music' ? 'radio' : 'music']?.();
  audio.set({ mode, error: null });
}

export function forgetAudio() {
  audio.set(EMPTY);
  position.set(START);
}
