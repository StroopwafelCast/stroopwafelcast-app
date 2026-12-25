import { useEffect, useRef } from 'react';

import { fetchClient } from '@/api/client';
import { secondsToTicks } from '@/lib/format';
import type { Method } from '@/lib/stream';

const HEARTBEAT_MS = 15_000;
const METHODS = { direct: 'Direct', remux: 'Remux', audio: 'Audio', transcode: 'Transcode' } as const;

type State = { player: string; paused: boolean } & (
  | { itemId: string; method: Method | undefined; position: () => number }
  | { channelId: string }
);

function send(state: State, stopped = false) {
  const film = 'itemId' in state ? state : null;
  fetchClient
    .POST('/api/activity', {
      body: {
        player: state.player,
        kind: film ? 'Video' : 'Live',
        itemId: film?.itemId ?? null,
        channelId: 'channelId' in state ? state.channelId : null,
        stationId: null,
        positionTicks: stopped || !film ? null : secondsToTicks(film.position()),
        paused: state.paused,
        method: stopped || !film?.method ? null : METHODS[film.method],
        stopped,
      },
    })
    .catch(() => undefined);
}

/**
 * What Administration → Activity shows for this player: every 15 s and on every pause, play and change of method (the
 * position is read when a report goes out), and stopped when the player closes.
 */
export function useActivity(state: State) {
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  const { paused } = state;
  const method = 'method' in state ? state.method : undefined;
  useEffect(() => {
    send(latest.current);
    const timer = setInterval(() => send(latest.current), HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [paused, method]);
  useEffect(() => () => send(latest.current, true), []);
}
