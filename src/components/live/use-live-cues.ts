import { useEffect, useRef, useState } from 'react';

import { read } from '@/components/live/use-live-stream';
import { CONTINUOUS } from '@/components/live/use-live-window';
import { resolveLink, type Segment, segmentsOf, subtitlesOf } from '@/lib/live';
import { addCues, type Cue, parseVtt } from '@/lib/subtitles';

const CHECK_MS = 500;
/** The playlist is read again at most this often, when what's ahead isn't in it yet. */
const PLAYLIST_MS = 2000;
/** Loaded around where it plays (ms): the texts of a segment come with it. */
const AROUND = { before: 4000, after: 4000 };

/**
 * The subtitles of a channel the server converts, drawn by the app: Android's player leaves out the colours of the
 * speakers. `track` is the one the stream names; `cues` are its texts by the server's clock (seconds), loaded around
 * `time` (ms) while `on`.
 */
export function useLiveCues(source: string | null, on: boolean, time: number | null) {
  const [track, setTrack] = useState<{ source: string; url: string; name: string } | null>(null);
  const [cues, setCues] = useState<{ url: string; list: Cue[] } | null>(null);
  const latest = useRef(time);
  useEffect(() => {
    latest.current = time;
  }, [time]);

  useEffect(() => {
    if (!source) return;
    let gone = false;
    void read(source).then((text) => {
      const found = text && subtitlesOf(text);
      if (!gone && found) setTrack({ source, url: resolveLink(source, found.link), name: found.name });
    });
    return () => {
      gone = true;
    };
  }, [source]);

  const url = track && track.source === source ? track.url : null;
  useEffect(() => {
    if (!url || !on) return;
    let gone = false;
    let reading = false;
    let readAt = 0;
    let segments: Segment[] = [];
    let list: Cue[] = [];
    const asked = new Set<string>();
    const load = async (segment: Segment) => {
      asked.add(segment.link);
      const text = await read(resolveLink(url, segment.link));
      if (gone) return;
      if (text == null) {
        asked.delete(segment.link);
        return;
      }
      const from = segment.start / 1000;
      const found = parseVtt(text).map((c) => ({ ...c, start: from + c.start, end: from + c.end }));
      if (!found.length) return;
      list = addCues(list, found);
      setCues({ url, list });
    };
    const check = async () => {
      const at = latest.current;
      if (at == null || reading) return;
      const known = segments.length > 0 && at >= segments[0].start && at + AROUND.after <= segments[segments.length - 1].end;
      if (!known && Date.now() - readAt >= PLAYLIST_MS) {
        reading = true;
        const text = await read(url);
        reading = false;
        readAt = Date.now();
        if (gone) return;
        if (text != null) segments = segmentsOf(text, CONTINUOUS);
      }
      for (const s of segments)
        if (s.end > at - AROUND.before && s.start < at + AROUND.after && !asked.has(s.link)) void load(s);
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [url, on]);

  return {
    track: url && track ? { key: url, label: track.name } : null,
    cues: on && cues && cues.url === url ? cues.list : NO_CUES,
  };
}

const NO_CUES: Cue[] = [];
