/** Server times are in ticks of 100 ns. */
export const TICKS_PER_SECOND = 10_000_000;

export function ticksToSeconds(ticks: number | null | undefined): number {
  return (ticks ?? 0) / TICKS_PER_SECOND;
}

export function secondsToTicks(seconds: number): number {
  return Math.round(seconds * TICKS_PER_SECOND);
}

/** 1:05:09 or 5:09. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** 1 h 52 min, or 47 min. */
export function runtime(ticks: number | null | undefined): string | null {
  const minutes = Math.round(ticksToSeconds(ticks) / 60);
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  return h ? `${h} h ${minutes % 60} min` : `${minutes} min`;
}

/** S1:E2, S1:E2–3, or E2 without a season. */
export function episodeLabel(item: {
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  episodeNumberEnd?: number | null;
}): string | null {
  if (item.episodeNumber == null) return null;
  const episodes =
    item.episodeNumberEnd != null && item.episodeNumberEnd !== item.episodeNumber
      ? `E${item.episodeNumber}–${item.episodeNumberEnd}`
      : `E${item.episodeNumber}`;
  return item.seasonNumber != null ? `S${item.seasonNumber}:${episodes}` : episodes;
}
