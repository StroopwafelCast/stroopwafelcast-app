import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { mediaPlaylist } from '@/components/live/use-live-stream';
import { type LiveWindow, windowOf } from '@/lib/live';

const REFRESH_MS = 15_000;
/** How this phone's player tells the time of a channel (`segmentsOf`). */
export const CONTINUOUS = Platform.OS === 'android';

/**
 * What of a channel can be rewound, read from its playlist (the players don't tell): once when it starts, and every 15 s
 * while `active` (the controls are up). That also keeps a paused channel going on the server. In between, the window's
 * end moves on with the clock: call the result with the time.
 */
export function useLiveWindow(source: string | null, active: boolean): (now: number) => LiveWindow | null {
  const [seen, setSeen] = useState<{ source: string; window: LiveWindow | null; at: number } | null>(null);
  const known = useRef<string | null>(null);
  useEffect(() => {
    if (!source) return;
    let gone = false;
    const refresh = async () => {
      const playlist = await mediaPlaylist(source);
      if (gone || !playlist) return;
      known.current = source;
      setSeen({ source, window: windowOf(playlist.text, CONTINUOUS), at: Date.now() });
    };
    if (active || known.current !== source) void refresh();
    const timer = active ? setInterval(() => void refresh(), REFRESH_MS) : undefined;
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [source, active]);
  return (now) =>
    seen?.window && seen.source === source
      ? { start: seen.window.start, end: seen.window.end + Math.max(0, now - seen.at) }
      : null;
}
