import type { components } from '@/api/schema';

type Track = components['schemas']['PlaybackSubtitle'];
export type SubtitleChoice = components['schemas']['SubtitleChoice'];

/** How a pick is kept for the show: the track as it's described, since each episode's tracks have their own keys. */
export function choiceOf(track: Track | undefined): SubtitleChoice {
  return track
    ? { off: false, language: track.language, label: track.label, forced: track.forced }
    : { off: true, language: null, label: null, forced: false };
}

/**
 * Subtitles the app draws itself: text, and picture subtitles (PGS, DVD) when the server sends them as pictures
 * (`drawsPictures`: its feature picture-subtitles). Not a disc's own, which are drawn apart.
 */
export function drawn(track: Track, drawsPictures: boolean): boolean {
  return track.discStream == null && (track.text || (drawsPictures && !!track.pictures));
}

/** Subtitles the app can show: those it draws, and picture subtitles the server burns in (not a disc's own). */
export function usable(track: Track, drawsPictures = false): boolean {
  return track.discStream == null && (drawn(track, drawsPictures) || track.burnable);
}

/**
 * The track in this episode that matches the show's choice: the same language (or none, as both) and label, else the
 * same language, forced as it was. Text first, then pictures the app draws, then ones burned in (those need a
 * transcode; never a forced one).
 */
export function trackFor(tracks: Track[], choice: SubtitleChoice, drawsPictures = false): Track | undefined {
  if (choice.off) return undefined;
  const matching = tracks.filter(
    (t) =>
      t.discStream == null &&
      t.language === choice.language &&
      t.forced === choice.forced &&
      (drawn(t, drawsPictures) || (t.burnable && !t.forced)),
  );
  const ordered = [
    ...matching.filter((t) => t.text),
    ...matching.filter((t) => !t.text && drawn(t, drawsPictures)),
    ...matching.filter((t) => !drawn(t, drawsPictures)),
  ];
  return ordered.find((t) => t.label === choice.label) ?? ordered[0];
}

/**
 * Where subtitles start, as on the web: the show's choice when this episode has that track, else a forced track in the
 * audio's language, else (unless the show's choice or this phone's is off) this phone's last language. Only subtitles
 * the app draws start by themselves (text before pictures), never ones that need a transcode.
 */
export function startSubtitle(
  tracks: Track[],
  choice: SubtitleChoice | null,
  /** This phone's language ("off" when none). */
  preferred: string,
  audioLanguage: string | null | undefined,
  drawsPictures = false,
): Track | undefined {
  const chosen = choice && trackFor(tracks, choice, drawsPictures);
  if (chosen) return chosen;
  const text = [...tracks.filter((t) => t.text), ...tracks.filter((t) => !t.text && drawn(t, drawsPictures))];
  const forced = text.find((t) => t.forced && t.language && t.language === audioLanguage);
  if (forced) return forced;
  if (choice?.off || preferred === 'off') return undefined;
  return text.find((t) => t.language === preferred && !t.forced) ?? text.find((t) => t.language === preferred);
}

/** A DVD title's own subtitles as the app draws them: the disc's stream, and whether only its forced lines show (off). */
export type DiscSubtitle = { stream: number; forcedOnly: boolean };

/**
 * Where a DVD title's own subtitles start, as on the web: the disc's choice when they're on, else this phone's language,
 * else the disc's choice (or the stream in the audio's language, else the first) with only its forced lines, as a DVD
 * player shows them with subtitles off.
 */
export function discSubtitleStart(
  tracks: Track[],
  /** The disc's own choice (its player's SPRM 2): the stream, and whether it's on. */
  chosen: { stream: number; shown: boolean } | null | undefined,
  /** This phone's language ("off" when none). */
  preferred: string,
  audioLanguage: string | null | undefined,
): DiscSubtitle | null {
  const disc = tracks.filter((t) => t.discStream != null);
  if (disc.length === 0) return null;
  const has = (n: number) => disc.some((t) => t.discStream === n);
  if (chosen?.shown && has(chosen.stream)) return { stream: chosen.stream, forcedOnly: false };
  const liked = preferred === 'off' ? undefined : disc.find((t) => t.language === preferred && !t.forced);
  if (liked) return { stream: liked.discStream!, forcedOnly: false };
  if (chosen && has(chosen.stream)) return { stream: chosen.stream, forcedOnly: true };
  const quiet = (audioLanguage && disc.find((t) => t.language === audioLanguage)) || disc[0];
  return { stream: quiet.discStream!, forcedOnly: true };
}
