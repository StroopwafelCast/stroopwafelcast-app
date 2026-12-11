import { useEffect, useState } from 'react';

import { fetchClient, type PlaybackInfo, serverHeaders, serverUrl } from '@/api/client';
import { type Cue, parseVtt } from '@/lib/subtitles';

/**
 * A text subtitle's cues, as on the web: an embedded track is asked for first (the server extracts it), then its WebVTT
 * is fetched, and fetched again while the server says it isn't complete.
 */
export function useSubtitleCues(info: PlaybackInfo, key: string | null): { cues: Cue[]; error: string | null } {
  const [loaded, setLoaded] = useState<{ key: string; cues: Cue[]; error: string | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    const track = info.subtitles.find((t) => t.key === key);
    if (!track) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (error: string) => !cancelled && setLoaded({ key, cues: [], error });
    const fetchCues = async () => {
      if (!track.external) {
        const { data, error } = await fetchClient.GET('/api/files/{id}/subtitles/{key}', {
          params: { path: { id: info.fileId, key } },
        });
        if (cancelled) return;
        if (error || data?.state === 'Failed') return fail(data?.message ?? 'These subtitles couldn’t be loaded.');
      }
      const response = await fetch(serverUrl(`/api/files/${info.fileId}/subtitles/${encodeURIComponent(key)}.vtt`), {
        headers: serverHeaders(),
      });
      if (cancelled) return;
      if (!response.ok) return fail('These subtitles couldn’t be loaded.');
      const cues = parseVtt(await response.text());
      if (cancelled) return;
      setLoaded({ key, cues, error: null });
      if (response.headers.get('X-Subtitle-Complete') === 'false')
        timer = setTimeout(() => void fetchCues().catch(() => undefined), cues.length ? 5000 : 1500);
    };
    fetchCues().catch(() => fail('These subtitles couldn’t be loaded.'));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [info, key]);
  return loaded && loaded.key === key ? loaded : { cues: [], error: null };
}
