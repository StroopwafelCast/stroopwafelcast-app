import { useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { $api, fetchClient, type Schemas, unwrap } from '@/api/client';
import { markFavorite } from '@/lib/audio';

export type Album = Schemas['AlbumSummary'];
export type Artist = Schemas['ArtistSummary'];

/** Makes a song, an album or an artist a favourite, or not any more. */
export function useMusicFavorite() {
  const queryClient = useQueryClient();
  const { mutate } = $api.useMutation('put', '/api/items/{id}/user-data', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (item: { id: string; isFavorite: boolean }) => {
    const isFavorite = !item.isFavorite;
    markFavorite(item.id, isFavorite);
    mutate(
      { params: { path: { id: item.id } }, body: { played: null, isFavorite } },
      {
        onError: (e) => {
          markFavorite(item.id, !isFavorite);
          Alert.alert('Not changed', e instanceof Error ? e.message : undefined);
        },
      },
    );
  };
}

/** The songs of an album, to play or queue it from outside its page. */
export async function albumTracks(id: string) {
  const { tracks } = await unwrap(fetchClient.GET('/api/music/albums/{id}', { params: { path: { id } } }));
  return tracks;
}

/** "3 songs", "1 album". */
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
