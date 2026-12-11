import type { PlaybackInfo } from '@/api/client';

/**
 * How a file is played: the file as it is (direct), its video copied with the audio copied or converted to AAC (remux,
 * audio), or converted (transcode). Converted streams come from the server's /remux as one fragmented MP4 that starts at
 * 0 at the asked-for start, with no length and no seeking: a seek is a new stream (docs/phone-app.md in the server).
 */
export type Method = 'direct' | 'remux' | 'audio' | 'transcode';

/** What the player tries, in order, until one plays. */
export function plannedMethods(info: Pick<PlaybackInfo, 'audio' | 'canTranscode' | 'container'>): Method[] {
  if (info.container === 'dvd') return [];
  const audio = info.audio.find((a) => a.isDefault) ?? info.audio[0];
  const methods: Method[] = ['direct', audio && audio.copyable ? 'remux' : 'audio'];
  if (info.canTranscode) methods.push('transcode');
  return methods;
}

export function isConverted(method: Method): boolean {
  return method !== 'direct';
}

/** The stream's path on the server for a method, starting at `start` seconds (converted streams only). */
export function streamPath(
  fileId: string,
  method: Method,
  { start = 0, session, audio, box }: { start?: number; session: string; audio?: number; box?: { width: number; height: number } },
): string {
  if (method === 'direct') return `/api/files/${fileId}/stream`;
  // Built by hand: React Native's URLSearchParams is partial.
  const query: [string, string][] = [['session', session]];
  if (start > 0) query.push(['start', start.toFixed(3)]);
  if (audio != null) query.push(['audio', String(audio)]);
  if (method === 'audio') query.push(['aac', 'true']);
  if (method === 'transcode') {
    query.push(['video', 'transcode']);
    if (box) query.push(['box', `${Math.round(box.width)}x${Math.round(box.height)}`]);
  }
  const search = query.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `/api/files/${fileId}/remux?${search}`;
}

/** Where a converted copy starts for a seek: copies start on a keyframe the server finds, transcodes exactly. */
export function needsKeyframe(method: Method): boolean {
  return method === 'remux' || method === 'audio';
}
