import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';

import { $api, serverHeaders, serverUrl } from '@/api/client';
import { useFeature } from '@/lib/features';
import type { PictureArea } from '@/lib/disc/picture-rect';
import { sheetPath, sheetsMade, tileAt } from '@/lib/trickplay';
import type { Preview } from './seek-bar';

/**
 * A video's seek previews, when the server has made any: asked again every 15 s while they're being made (asking moves
 * the video to the front of the server's pass). Its sheets are fetched ahead, so a thumbnail shows as soon as it's asked
 * for. No content: it gets none. `picture`: where the picture is inside black bars, from servers that say so.
 */
export function usePreview(fileId: string, enabled = true): (Preview & { picture: PictureArea | null }) | undefined {
  const query = $api.useQuery(
    'get',
    '/api/files/{id}/trickplay',
    { params: { path: { id: fileId } } },
    { retry: false, enabled, refetchInterval: (q) => (q.state.data && q.state.data.count < q.state.data.total ? 15_000 : false) },
  );
  const info = query.data;
  const areas = useFeature('picture-area');
  const asked = useRef(new Set<string>());
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!info) return;
    for (let n = 0; n < sheetsMade(info); n++) {
      const path = sheetPath(fileId, info, n);
      if (asked.current.has(path)) continue;
      asked.current.add(path);
      void Image.prefetch(serverUrl(path), { headers: serverHeaders(), cachePolicy: 'memory-disk' }).then((ok) => {
        if (ok) setLoaded((all) => new Set(all).add(path));
        else asked.current.delete(path); // asked again at the next refetch
      });
    }
  }, [fileId, info]);
  return useMemo(
    () =>
      info
        ? {
            at: (seconds: number) => tileAt(fileId, info, seconds),
            source: (path: string) => ({ uri: serverUrl(path), headers: serverHeaders() }),
            loaded,
            picture: areas ? info.picture : null,
          }
        : undefined,
    [fileId, info, loaded, areas],
  );
}
