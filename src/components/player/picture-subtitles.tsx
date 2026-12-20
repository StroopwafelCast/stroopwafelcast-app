import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { fetchClient, type Schemas } from '@/api/client';
import type { Download } from '@/lib/download-state';
import { savedPictureUnits } from '@/lib/downloads';
import { placeUnit, type Rect } from '@/lib/disc/picture-rect';
import { mergeUnits, unitAt } from '@/lib/disc/subtitles';

/** A file's picture subtitle (PGS, DVD): a PNG placed on the frame it was authored for. */
export type PictureUnit = Schemas['PictureUnit'];

/** A track's pictures read so far, and the frame they're placed on (a Blu-ray's 1920 × 1080, a DVD's 720 × 576). */
export type PictureUnits = {
  units: PictureUnit[];
  frame: { width: number; height: number };
  error: string | null;
};

/** How long to wait before asking again for what the server is still reading out of the file. */
const POLL_MS = 5000;

const NONE: PictureUnits = {
  units: [],
  frame: { width: 1920, height: 1080 },
  error: null,
};

/**
 * A file's picture subtitles from the server (`/subtitles/{key}/pictures`), as on the web: page by page from the start,
 * the next at once after a page with pictures, else in 5 s while the server is still reading them out of the file. A
 * download's were saved beside it. Null `trackKey`: nothing.
 */
export function usePictureUnits({
  fileId,
  trackKey,
  title,
  local,
}: {
  fileId: string;
  trackKey: string | null;
  /** A Blu-ray's video besides the film. */
  title?: string;
  local?: Download;
}): PictureUnits {
  const saved = useMemo(() => {
    if (!local || !trackKey) return null;
    return (
      savedPictureUnits(local, trackKey) ?? {
        ...NONE,
        error: 'These subtitles weren’t downloaded.',
      }
    );
  }, [local, trackKey]);
  const [read, setRead] = useState<PictureUnits & { key: string | null }>({
    key: trackKey,
    ...NONE,
  });
  useEffect(() => {
    if (!trackKey || local) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let next = 0;
    const ask = async () => {
      const { data, error } = await fetchClient
        .GET('/api/files/{id}/subtitles/{key}/pictures', {
          params: {
            path: { id: fileId, key: trackKey },
            query: { offset: next, ...(title && { title }) },
          },
        })
        .catch(() => ({ data: undefined, error: undefined }));
      if (cancelled) return;
      if (error) {
        setRead({
          key: trackKey,
          ...NONE,
          error: 'These subtitles couldn’t be loaded.',
        });
        return;
      }
      if (data) {
        next = data.next;
        setRead((r) => ({
          key: trackKey,
          units: mergeUnits(r.key === trackKey ? r.units : [], data.units),
          frame: { width: data.width, height: data.height },
          error: null,
        }));
        if (data.complete) return;
      }
      // A page with pictures: more is there already. Otherwise the server is still reading (or was busy, or offline).
      timer = setTimeout(() => void ask(), data && data.units.length > 0 ? 0 : POLL_MS);
    };
    void ask();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fileId, trackKey, title, local]);
  if (saved) return saved;
  return read.key === trackKey ? read : NONE;
}

/**
 * The picture at `time` (seconds of the file) over the video: the frame fitted to the file's coded size `video`, shown
 * at `picture` on the screen (`box`), kept inside the screen.
 */
export function PictureSubtitles({
  units,
  frame,
  time,
  video,
  picture,
  box,
}: Pick<PictureUnits, 'units' | 'frame'> & {
  time: number;
  video: { width: number; height: number };
  picture: Rect;
  box: { width: number; height: number };
}) {
  const unit = unitAt(units, time, false);
  if (!unit || picture.width <= 0) return null;
  const at = placeUnit(unit, frame, video, picture, box);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image
        source={{ uri: `data:image/png;base64,${unit.png}` }}
        style={{
          position: 'absolute',
          left: at.x,
          top: at.y,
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
