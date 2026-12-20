import { router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { $api } from '@/api/client';
import { Failure, Player } from '@/components/player/player';
import { Loading } from '@/components/ui';
import { finishedDownload, savedInfo, sawVersion } from '@/lib/downloads';
import { useServerReachable } from '@/lib/reachable';

export default function PlayRoute() {
  // [title]: one of a disc's extras (a DVD's "1:3", a Blu-ray's "0:121"), on the file [file]; the film when left out.
  const { id, t, title, file } = useLocalSearchParams<{ id: string; t?: string; title?: string; file?: string }>();
  // A downloaded item plays from the phone, with what was saved beside it, online too, unless the server has a newer
  // version of the file (outdated) and can be reached. The server's playback info is still asked for: with a download
  // of the same version it brings Up next, and it tells whether the download is outdated.
  const [local] = useState(() => (title ? undefined : finishedDownload(id)));
  const localInfo = useMemo(() => (local ? savedInfo(local) : null), [local]);
  const info = $api.useQuery(
    'get',
    '/api/items/{id}/playback',
    { params: { path: { id }, query: title ? { title, ...(file && { fileId: file }) } : undefined } },
    { staleTime: 0, retry: localInfo ? false : 3 },
  );
  // Only what the server says now counts (not a copy cached from earlier); a server older than versions leaves it out.
  const fresh = info.isSuccess && info.isFetchedAfterMount;
  const serverVersion = fresh ? ((info.data.version as string | undefined) ?? null) : undefined;
  // Offline, the query waits for the network (paused) rather than failing.
  const reachable = useServerReachable();
  const unreachable = info.isError || info.fetchStatus === 'paused' || !reachable;
  useEffect(() => {
    if (local && serverVersion !== undefined) sawVersion(local.key, serverVersion);
  }, [local, serverVersion]);
  // Outdated when it opened: the server's newer file once it answers, the download when it can't be reached (null
  // until then). Decided once: what turns out outdated while it plays goes on playing.
  const [outdated] = useState(() => !!local?.outdated);
  const decided: 'local' | 'server' | null = !localInfo
    ? 'server'
    : !outdated || unreachable
      ? 'local'
      : serverVersion === undefined
        ? null
        : serverVersion && serverVersion === local?.version
          ? 'local'
          : 'server';
  // Kept once decided: a network that comes back while the download plays doesn't switch it to the server.
  const [source, setSource] = useState(decided);
  if (source === null && decided !== null) setSource(decided);
  const sameVersion = !!local?.version && serverVersion === local.version;
  // A DVD opens in the disc's page, menu and all (a title of it, an extra, plays here): from the server, or from a
  // download with its menus (one without plays its film here).
  const discFrom = title
    ? null
    : source === 'server' && info.data?.disc
      ? 'server'
      : source === 'local' && local?.menu
        ? 'local'
        : null;
  const toDisc = discFrom !== null;
  useEffect(() => {
    if (discFrom)
      router.replace({ pathname: '/disc/[id]', params: { id, ...(t ? { t } : {}), ...(discFrom === 'local' ? { local: '1' } : {}) } });
  }, [discFrom, id, t]);

  useKeepAwake();

  return (
    <View style={styles.page}>
      {/* Full screen: the system bars come back for a moment with a swipe from the edge. */}
      <StatusBar hidden />
      <NavigationBar hidden />
      {source === 'local' && localInfo && local && !toDisc ? (
        <Player key={localInfo.itemId} info={localInfo} start={Number(t ?? 0) || 0} local={local} online={sameVersion ? info.data : undefined} />
      ) : source === null || info.isPending || toDisc ? (
        <Loading />
      ) : info.isError ? (
        <Failure message={(info.error as unknown) instanceof Error ? (info.error as unknown as Error).message : 'This can’t be played.'} />
      ) : (
        <Player key={`${info.data.itemId}:${title ?? ''}`} info={info.data} start={Number(t ?? 0) || 0} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
});
