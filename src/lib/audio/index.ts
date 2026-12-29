import { endMusic, quietMusic, toggleMusic } from './music';
import { endRadio, stopRadio, toggleRadio } from './radio';
import { audio, forgetAudio } from './state';

export * from './music';
export * from './radio';
export { audio, playingTrack, type Station, type Track, useAudio, usePosition } from './state';

export const toggleAudio = () => (audio.get().mode === 'radio' ? toggleRadio() : toggleMusic());

/** A film or a channel starts: the music pauses, and the radio stops, which frees its tuner for a channel. */
export function quietAudio() {
  if (audio.get().mode === 'radio') stopRadio();
  else quietMusic();
}

/** Signed out, or another server. */
export function endAudio() {
  endRadio();
  endMusic();
  forgetAudio();
}
