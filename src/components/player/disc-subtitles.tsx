import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { fetchClient } from '@/api/client';
import type { Download } from '@/lib/download-state';
import { savedDiscUnits } from '@/lib/downloads';
import { decodePixels, paint } from '@/lib/disc/overlay';
import { fromStorage, keptInside, type Rect } from '@/lib/disc/picture-rect';
import { type DiscUnit, mergeUnits, unitAt } from '@/lib/disc/subtitles';
import { palettedPng, pngUri } from '@/lib/png';

/** How often the units read so far are asked for again while the server is still reading the title. */
const POLL_MS = 5000;

/** A stream's subtitles read so far, and the title's palette their colours point into. */
export type DiscUnits = { units: DiscUnit[]; palette: string[] };

const NONE: DiscUnits = { units: [], palette: [] };

/**
 * A DVD title's subtitles from the server: the units it reads out of the title (`GET /api/discs/{file}/subtitles`). The
 * first ask starts the server reading from where the player is (`from`); until it's done, the rest is asked for every
 * 5 s. Null `stream`: nothing.
 */
export function useDiscUnits({
  fileId,
  title,
  angle,
  stream,
  from,
  local,
  trackKey,
}: {
  /** A download: its saved units of the track `trackKey`, instead of the server's. */
  local?: Download;
  trackKey?: string | null;
  fileId: string;
  title: string;
  angle: number;
  stream: number | null;
  /** Where the player is (seconds into the title), read once when the stream changes. */
  from: () => number;
}): DiscUnits {
  const key = `${fileId}:${title}:${angle}:${stream}`;
  const saved = useMemo(() => (local && trackKey ? (savedDiscUnits(local, trackKey) ?? NONE) : null), [local, trackKey]);
  const [read, setRead] = useState<DiscUnits & { key: string }>({
    key,
    ...NONE,
  });
  const fromRef = useRef(from);
  useEffect(() => {
    fromRef.current = from;
  });
  useEffect(() => {
    if (stream == null || local) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let offset = 0;
    const ask = async () => {
      const { data } = await fetchClient
        .GET('/api/discs/{fileId}/subtitles', {
          params: {
            path: { fileId },
            query: {
              title,
              stream,
              angle,
              from: Math.max(0, fromRef.current()),
              offset,
            },
          },
        })
        .catch(() => ({ data: undefined }));
      if (cancelled) return;
      if (data) {
        offset = data.next;
        setRead((r) => ({
          key,
          units: mergeUnits(r.key === key ? r.units : [], data.units),
          palette: [...data.palette],
        }));
      }
      // A failure (the server is busy, or offline for a moment) is asked again too.
      if (!data?.complete) timer = setTimeout(() => void ask(), POLL_MS);
    };
    void ask();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fileId, title, angle, stream, key, local]);
  if (local) return saved ?? NONE;
  return read.key === key ? read : NONE;
}

/**
 * The unit on screen at `time` (seconds into the title), drawn over the picture: the disc's storage frame (720 × 576
 * for PAL) stretched over `picture`, the unit a paletted PNG of its own rectangle. With `forcedOnly` only the disc's
 * forced lines show (subtitles off, as a DVD player does).
 */
export function DiscSubtitles({
  units,
  palette,
  time,
  forcedOnly,
  picture,
  storage,
  box,
}: DiscUnits & {
  time: number;
  forcedOnly: boolean;
  picture: Rect;
  storage: { width: number; height: number };
  box: { width: number; height: number };
}) {
  const unit = unitAt(units, time, forcedOnly);
  const uri = useMemo(() => {
    if (!unit || unit.width <= 0 || unit.height <= 0) return null;
    const drawn = paint(unit, decodePixels(unit.pixels, unit.width * unit.height), palette, null, [], null);
    return pngUri(palettedPng(drawn.width, drawn.height, drawn.indices, drawn.colours.slice(0, 4)));
  }, [unit, palette]);
  if (!unit || !uri || picture.width <= 0) return null;
  const at = fromStorage(picture, storage, unit);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image
        source={{ uri }}
        style={{
          position: 'absolute',
          left: at.x,
          top: keptInside(at.y, at.height, box.height),
          width: at.width,
          height: at.height,
        }}
        contentFit="fill"
        transition={null}
        cachePolicy="none"
      />
    </View>
  );
}
