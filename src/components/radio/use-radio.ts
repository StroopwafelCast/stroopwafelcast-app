import { useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { $api, fetchClient, unwrap } from '@/api/client';
import { audio, type Station } from '@/lib/audio';

const REFRESH_MS = 30_000;

/** The stations, with what's on; asked again while `live` (a screen that shows them). */
export function useStations(live: boolean, enabled = true) {
  return $api.useQuery('get', '/api/radio/stations', {}, { refetchInterval: live ? REFRESH_MS : false, enabled });
}

/** Makes a station a favourite, or not any more: shown at once, taken back when the server refuses. */
export function useStationFavorite() {
  const queryClient = useQueryClient();
  const { queryKey } = $api.queryOptions('get', '/api/radio/stations', {});
  const mark = (id: string, favorite: boolean) => {
    queryClient.setQueryData<Station[]>(queryKey, (list) => list?.map((s) => (s.id === id ? { ...s, favorite } : s)));
    const { station } = audio.get();
    if (station?.id === id) audio.set({ station: { ...station, favorite } });
  };
  return (station: Station) => {
    const favorite = !station.favorite;
    mark(station.id, favorite);
    unwrap(
      fetchClient.PUT('/api/radio/stations/{id}/favorite', { params: { path: { id: station.id } }, body: { favorite } }),
    ).catch((e: unknown) => {
      mark(station.id, !favorite);
      Alert.alert('Not changed', e instanceof Error ? e.message : undefined);
    });
  };
}
