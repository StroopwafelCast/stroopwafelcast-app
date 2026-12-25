import { useQueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { $api, fetchClient, type LiveChannel, unwrap } from '@/api/client';

const REFRESH_MS = 60_000;

/** The channels this person may watch, with what's on; asked again every minute while `live` (a screen that shows them). */
export function useChannels(live = false) {
  return $api.useQuery('get', '/api/livetv/channels', {}, { refetchInterval: live ? REFRESH_MS : false });
}

/** The time (ms), moving on every 15 s while the screen is in front: the progress of programmes. */
export function useNow(): number {
  const focused = useIsFocused();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!focused) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [focused]);
  return now;
}

/** Makes a channel a favourite, or not any more: shown at once, taken back when the server refuses. */
export function useFavorite() {
  const queryClient = useQueryClient();
  const { queryKey } = $api.queryOptions('get', '/api/livetv/channels', {});
  const mark = (id: string, favorite: boolean) =>
    queryClient.setQueryData<LiveChannel[]>(queryKey, (list) => list?.map((c) => (c.id === id ? { ...c, favorite } : c)));
  return (channel: LiveChannel) => {
    const favorite = !channel.favorite;
    mark(channel.id, favorite);
    unwrap(
      fetchClient.PUT('/api/livetv/channels/{id}/favorite', { params: { path: { id: channel.id } }, body: { favorite } }),
    ).catch((e: unknown) => {
      mark(channel.id, !favorite);
      Alert.alert('Not changed', e instanceof Error ? e.message : undefined);
    });
  };
}
