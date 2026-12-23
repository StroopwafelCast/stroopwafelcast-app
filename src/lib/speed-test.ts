/**
 * The speed test before a film starts on Auto, and before Auto climbs (the web's speed-test.ts, the server's
 * docs/auto-quality.md): `GET /api/playback/speedtest?bytes=N` (random bytes from the server's memory), timed by the
 * bytes after the first chunk over the time since it, so the request's round trip doesn't count. It starts with
 * FIRST_BYTES and stops as soon as it knows enough (`testDone`): the speed covers what's needed, a download took long
 * enough to trust, the largest finished, or BUDGET is spent (then the speed so far). Pure: the caller hands it a fetch
 * that streams the body (expo/fetch in the app).
 */

/** The first download (~1.4 s at 3 Mbps). */
export const FIRST_BYTES = 512 * 1024;
/** The largest download (PlaybackEndpoints.SpeedTestMaxBytes on the server). */
export const MAX_BYTES = 16 * 1024 * 1024;
/** A download that took this long (seconds) is past TCP's slow start: its speed is the connection's. */
export const LONG_ENOUGH = 0.3;
/** What the next download aims to take (seconds) at the speed measured so far. */
export const AIM = 0.4;
const MIN_GROWTH = 2;
const MAX_GROWTH = 8;
/** The whole test, in milliseconds: on a slow connection it ends here with what it has. */
export const BUDGET = 2000;
/** When the budget ends a download, its speed so far counts if it was timed this long (seconds). */
export const PARTIAL_ENOUGH = 0.2;

/** The next download's size: about AIM seconds at `bps`, MIN_GROWTH–MAX_GROWTH times `last`, at most MAX_BYTES. */
export function nextSize(last: number, bps: number): number {
  const aimed = (bps * AIM) / 8;
  const grown = Math.max(last * MIN_GROWTH, Math.min(last * MAX_GROWTH, aimed));
  return Math.round(Math.min(MAX_BYTES, grown));
}

/** Whether a finished download of `bytes` that measured `bps` over `seconds` is the answer. */
export function testDone({ bytes, bps, seconds, need }: { bytes: number; bps: number; seconds: number; need: number }): boolean {
  return bps >= need || seconds >= LONG_ENOUGH || bytes >= MAX_BYTES;
}

type Body = { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } };
/** A fetch that streams the body: GET of a path on the server. */
export type SpeedFetch = (path: string, signal: AbortSignal) => Promise<{ ok: boolean; body: Body | null }>;

/** One download: the bytes after the first chunk, the seconds since it, and whether it got to the end. */
type Timed = { bytes: number; seconds: number; complete: boolean };

/**
 * Measures the download speed in bits per second, or null when it couldn't (an error, `signal` aborted, nothing timed
 * before the budget ran out). `need` is the speed that's enough (Infinity when unknown).
 */
export async function measureSpeed({
  need,
  fetch: get,
  signal,
  budget = BUDGET,
  now = () => performance.now(),
}: {
  need: number;
  fetch: SpeedFetch;
  signal?: AbortSignal;
  budget?: number;
  now?: () => number;
}): Promise<number | null> {
  const stop = new AbortController();
  const abort = () => stop.abort();
  if (signal?.aborted) return null;
  signal?.addEventListener('abort', abort);
  // Also ends a download that gets no bytes at all (a stuck connection).
  const timer = setTimeout(abort, budget);
  const started = now();

  const download = async (size: number): Promise<Timed | null> => {
    let first = 0;
    let last = 0;
    let total = 0;
    let timed = 0;
    const sofar = (complete: boolean): Timed => ({ bytes: timed, seconds: (last - first) / 1000, complete });
    try {
      const response = await get(`/api/playback/speedtest?bytes=${size}`, stop.signal);
      if (!response.ok || !response.body) return null;
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return sofar(true);
        const t = now();
        const length = value?.byteLength ?? 0;
        if (total === 0) first = t;
        else timed += length;
        total += length;
        last = t;
        if (t - started >= budget) {
          void reader.cancel().catch(() => undefined);
          return sofar(false);
        }
      }
    } catch {
      // Our own budget ending the download is an answer; anything else (the network, the player leaving) isn't.
      return stop.signal.aborted && !signal?.aborted ? sofar(false) : null;
    }
  };

  try {
    let size = FIRST_BYTES;
    let measured: number | null = null;
    for (;;) {
      const d = await download(size);
      if (!d) return signal?.aborted ? null : measured;
      if (!d.complete) return d.seconds >= PARTIAL_ENOUGH ? (d.bytes * 8) / d.seconds : measured;
      // A download that came in one or two chunks (a fast link) has nothing to time: the next one can be bigger.
      const timedEnough = d.seconds > 0 && d.bytes >= size / 2;
      if (timedEnough) {
        measured = (d.bytes * 8) / d.seconds;
        if (testDone({ bytes: size, bps: measured, seconds: d.seconds, need })) return measured;
      } else if (size >= MAX_BYTES) return measured;
      size = timedEnough ? nextSize(size, measured!) : Math.min(MAX_BYTES, size * MAX_GROWTH);
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** "3 Mbps", "750 kbps". */
export function speedText(bps: number): string {
  if (bps >= 10_000_000) return `${Math.round(bps / 1_000_000)} Mbps`;
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}
