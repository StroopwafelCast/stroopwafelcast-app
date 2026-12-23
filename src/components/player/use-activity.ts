import { useEffect, useRef } from 'react';

import { fetchClient } from '@/api/client';
import { secondsToTicks } from '@/lib/format';
import type { Method } from '@/lib/stream';

const HEARTBEAT_MS = 15_000;
const METHODS = { direct: 'Direct', remux: 'Remux', audio: 'Audio', transcode: 'Transcode' } as const;

type State = { player: string; itemId: string; paused: boolean; method: Method | undefined; position: () => number };

function send(state: State, stopped = false) {
  fetchClient
    .POST('/api/activity', {
      body: {
        player: state.player,
        kind: 'Video',
        itemId: state.itemId,
        channelId: null,
        stationId: null,
        positionTicks: stopped ? null : secondsToTicks(state.position()),
        paused: state.paused,
        method: stopped || !state.method ? null : METHODS[state.method],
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
  const { paused, method } = state;
  useEffect(() => {
    send(latest.current);
    const timer = setInterval(() => send(latest.current), HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [paused, method]);
  useEffect(() => () => send(latest.current, true), []);
}
