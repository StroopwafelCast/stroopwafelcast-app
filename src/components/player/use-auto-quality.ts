import { fetch as streamingFetch } from 'expo/fetch';
import type { VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { type PlaybackInfo, serverHeaders, serverUrl } from '@/api/client';
import {
  BufferTrend,
  capped,
  FULL_AHEAD,
  FULL_FOR,
  higherLevel,
  ladder,
  type Level,
  lowerLevel,
  needsSpeedTest,
  readRemembered,
  rememberedText,
  SAFETY,
  SETTLE,
  speedFromRate,
  startLevel,
  tooSlow,
  UP_SAFETY,
  upHold,
} from '@/lib/auto-quality';
import { type MobileLimit, mobileLimit, onMobileData, useMobileData } from '@/lib/network';
import type { Quality } from '@/lib/plan';
import { store, stored } from '@/lib/preferences';
import { measureSpeed, type SpeedFetch } from '@/lib/speed-test';

/** Between speed tests that didn't lead up (ms); doubles each time, at most 10 minutes. */
const RETEST = 60_000;

/** The speed test on the server, through a fetch that streams the body. */
const speedFetch: SpeedFetch = async (path, signal) => {
  const response = await streamingFetch(serverUrl(path), { headers: serverHeaders(), signal });
  return { ok: response.ok, body: response.body };
};

function remember(network: string, bps: number) {
  store('speeds', rememberedText(stored('speeds', ''), network, bps, Date.now()));
}

/** Auto's ladder for a film on this phone now: capped to the viewer's limit on mobile data. */
function levelsFor(info: PlaybackInfo, screen: readonly [number, number], limit: MobileLimit): Level[] {
  return capped(ladder(info, screen), info, limit);
}

/**
 * Where a film starts on Auto without a test: the level the remembered speed for this network says (always the top:
 * a lower one is tested first), and whether a speed test decides instead before the stream loads.
 */
export function autoStart(info: PlaybackInfo, screen: readonly [number, number]): { level: Quality; test: boolean } {
  const levels = levelsFor(info, screen, onMobileData() ? mobileLimit() : null);
  const remembered = readRemembered(stored('speeds', ''), info.network, Date.now());
  return { level: levels[0].quality, test: needsSpeedTest(levels, remembered) };
}

/**
 * Auto for a stream from the server (auto-quality.ts): where it starts (the remembered speed for this network, or a
 * speed test first: [test], from `autoStart`), down on a stall or a buffer running low, up after a speed test once the
 * buffer stays full, and down to the viewer's limit on mobile data. [enabled]: the Quality menu says Auto (a size
 * picked plays as picked). [level]: the level the stream plays; [setLevel] restarts it at the playhead at another
 * ([restart] false: the stream hasn't loaded yet). [wanted]: whether the viewer wants it playing (not paused), so
 * buffering is a stall.
 */
export function useAutoQuality({
  player,
  info,
  enabled,
  test,
  level,
  setLevel,
  status,
  attempt,
  wanted,
  screen,
}: {
  player: VideoPlayer;
  info: PlaybackInfo;
  enabled: boolean;
  test: boolean;
  level: Quality;
  setLevel: (quality: Quality, restart: boolean) => void;
  status: string;
  attempt: unknown;
  wanted: () => boolean;
  screen: readonly [number, number];
}) {
  const mobile = useMobileData();
  const limit = mobile ? mobileLimit() : null;
  const [screenWidth, screenHeight] = screen;
  const levels = useMemo(() => levelsFor(info, [screenWidth, screenHeight], limit), [info, screenWidth, screenHeight, limit]);

  // A speed test before the stream loads, when the remembered speed can't say the top fits.
  const [ready, setReady] = useState(() => !enabled || !test);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (ready) return;
    const stop = new AbortController();
    const shown = setTimeout(() => setChecking(true), 500);
    const remembered = readRemembered(stored('speeds', ''), info.network, Date.now());
    void measureSpeed({ need: levels[0].bitrate / SAFETY, fetch: speedFetch, signal: stop.signal }).then((bps) => {
      clearTimeout(shown);
      if (stop.signal.aborted) return;
      if (bps) remember(info.network, bps);
      setLevel(startLevel(levels, bps ?? remembered).quality, false);
      setChecking(false);
      setReady(true);
    });
    return () => {
      clearTimeout(shown);
      stop.abort();
    };
    // Once, before the film starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On mobile data, a level above the limit goes at once (and back on Wi-Fi it may climb again).
  useEffect(() => {
    if (!enabled || !ready || levels.some((l) => l.quality === level)) return;
    setLevel(levels[0].quality, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levels, enabled, ready]);

  // While it plays: judged once a second.
  const state = useRef({ drops: 0, switchedAt: 0, playingSince: 0, fullSince: 0, stalledSince: 0, nextTest: 0, tests: 0, testing: false });
  const trend = useRef(new BufferTrend());
  useEffect(() => {
    trend.current.reset();
    state.current.playingSince = 0;
    state.current.fullSince = 0;
    state.current.stalledSince = 0;
  }, [attempt]);
  useEffect(() => {
    if (status === 'readyToPlay' && !state.current.playingSince) state.current.playingSince = Date.now();
  }, [status]);

  const live = useRef({ levels, level, status, enabled, ready });
  useEffect(() => {
    live.current = { levels, level, status, enabled, ready };
  });

  useEffect(() => {
    const timer = setInterval(() => {
      const { levels: ladderNow, level: current, status: now, enabled: on, ready: started } = live.current;
      const s = state.current;
      const t = Date.now();
      if (!on || !started || !s.playingSince || AppState.currentState !== 'active' || !wanted() || s.testing) return;
      const buffered = player.bufferedPosition;
      const ahead = buffered - player.currentTime;
      trend.current.add(t, buffered, player.currentTime);
      if (t - s.playingSince < SETTLE) return;
      const at = ladderNow.find((l) => l.quality === current) ?? ladderNow[0];

      // Down: a stall (buffering for over a second), or little left and the film arriving at about real time.
      s.stalledSince = now === 'loading' ? s.stalledSince || t : 0;
      const rate = trend.current.rate();
      if (tooSlow({ stalled: !!s.stalledSince && t - s.stalledSince >= 1000, ahead, rate })) {
        const lower = lowerLevel(ladderNow, current, speedFromRate(rate, at.bitrate));
        if (!lower) return;
        s.drops += 1;
        s.switchedAt = t;
        setLevel(lower.quality, true);
        return;
      }

      // Up: the buffer full for a while, the hold since the last drop over, and a speed test says a level above fits.
      s.fullSince = ahead >= FULL_AHEAD ? s.fullSince || t : 0;
      if (current === ladderNow[0].quality || !s.fullSince || t - s.fullSince < FULL_FOR) return;
      if (t - s.switchedAt < upHold(s.drops) || t < s.nextTest) return;
      s.testing = true;
      void measureSpeed({ need: ladderNow[0].bitrate / UP_SAFETY, fetch: speedFetch }).then((bps) => {
        s.testing = false;
        if (bps) remember(info.network, bps);
        const higher: Level | null = higherLevel(live.current.levels, live.current.level, bps);
        if (!higher) {
          s.tests += 1;
          s.nextTest = Date.now() + Math.min(RETEST * 2 ** (s.tests - 1), 600_000);
          return;
        }
        s.tests = 0;
        s.switchedAt = Date.now();
        setLevel(higher.quality, true);
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  /** After a jump in the stream: its short wait and its changed buffer say nothing about the connection. */
  const jumped = useCallback(() => {
    trend.current.reset();
    state.current.stalledSince = 0;
    if (state.current.playingSince) state.current.playingSince = Date.now();
  }, []);

  return { ready, checking, levels, jumped };
}
