/**
 * How a file is played: the file as it is (direct), its video copied with the audio copied or converted to AAC (remux,
 * audio), or converted (transcode). Converted streams come as HLS (/hls) and start at 0 at the asked-for start. A seek
 * near the playhead stays in the stream (`inStream`), and any other seek is a new stream (docs/phone-app.md in the server).
 * Older servers give the same streams only as one fragmented MP4 (/remux), with no length and no seeking: there each seek
 * is a new stream, and the iPhone does not play it.
 */
export type Method = 'direct' | 'remux' | 'audio' | 'transcode';

export function isConverted(method: Method): boolean {
  return method !== 'direct';
}

export type StreamOptions = {
  start?: number;
  session: string;
  audio?: number;
  /** The screen, which an Auto transcode fits into. */
  box?: { width: number; height: number };
  /** A size chosen in the player ("720"): the transcode fits into that instead. */
  quality?: string;
  /** A picture subtitle's key, drawn into the transcode. */
  burn?: string | null;
  /** A disc's title (a DVD's "1:3", title set and program chain; a Blu-ray's "0:121", its playlist): the film when left out. */
  title?: string | null;
  /** A DVD title's angle (1–9) in its angle blocks. */
  angle?: number;
};

/** What a converted stream is asked for with, as one MP4 (/remux) or as HLS (/hls). */
export function streamQuery(method: Method, { start = 0, session, audio, box, quality, burn, title, angle }: StreamOptions) {
  const transcode = method === 'transcode';
  return {
    session,
    ...(start > 0 && { start: Number(start.toFixed(3)) }),
    ...(audio != null && { audio }),
    ...(method === 'audio' && { aac: true }),
    ...(transcode && { video: 'transcode' }),
    ...(transcode && (quality ? { quality } : box && { box: `${Math.round(box.width)}x${Math.round(box.height)}` })),
    ...(transcode && burn && { burn }),
    ...(title && { title }),
    ...(transcode && title && angle && angle > 1 && { angle }),
  };
}

/** The stream's path on the server for a method, starting at `start` seconds (converted streams only). */
export function streamPath(fileId: string, method: Method, options: StreamOptions): string {
  if (method === 'direct') return `/api/files/${fileId}/stream`;
  // Built by hand: React Native's URLSearchParams is partial.
  const search = Object.entries(streamQuery(method, options))
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `/api/files/${fileId}/remux?${search}`;
}

/** Where a converted copy starts for a seek: copies start on a keyframe the server finds, transcodes exactly. */
export function needsKeyframe(method: Method): boolean {
  return method === 'remux' || method === 'audio';
}

/** Film (seconds) that the server certainly still has before what an HLS stream loaded: it keeps 120, and deletes whole segments. */
const KEPT = 100;

/**
 * Whether an HLS stream can jump to `target` (film time) by itself. `offset`: the film time of the stream's start.
 * `reached`: the stream time up to which the player has loaded it. The server has those segments for the player, also
 * when the player itself let go of them.
 */
export function inStream(target: number, { offset, reached }: { offset: number; reached: number }): boolean {
  const at = target - offset;
  return at >= Math.max(0, reached - KEPT) && at <= reached - 1;
}
