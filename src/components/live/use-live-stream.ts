import type { VideoPlayer, VideoPlayerStatus } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { ApiError, fetchClient, type Schemas, serverUrl, unwrap, userAgent } from '@/api/client';
import { afterFailure, FIRST_TRY, newestSegment, resolveLink, type Tries, variantOf } from '@/lib/live';

export type LivePlayInfo = Schemas['LivePlayInfo'];

/** Without a picture this long, at the start or later, the channel is asked for again. */
const STALL_MS = 20_000;
/** A stream that played this long and breaks off starts with all its tries again. */
const STABLE_MS = 30_000;
/** A new channel waits at most this long until the server knows that the one before is left (its tuner is free then). */
const LEAVE_WAIT_MS = 1500;
/** A stream with an end that is this short is a slate ("Starts at 20:00"), looped until the broadcast is there. */
const SLATE_SECONDS = 300;

let leaving: Promise<unknown> = Promise.resolve();

function leave(id: string, viewer: string) {
  leaving = fetchClient
    .POST('/api/livetv/channels/{id}/leave', { params: { path: { id }, query: { viewer } } })
    .catch(() => undefined);
}

/**
 * The stream's links carry their own token, and the server passes them on from anywhere: the sign-in token stays out of
 * their requests.
 */
export const streamHeaders = { 'User-Agent': userAgent };

export async function read(url: string): Promise<string | null> {
  const response = await fetch(url, { headers: streamHeaders }).catch(() => null);
  return response?.ok ? response.text() : null;
}

/** The playlist with the segments, behind a master playlist or not; null when it can't be read. */
export async function mediaPlaylist(url: string): Promise<{ url: string; text: string } | null> {
  const first = await read(url);
  if (first == null) return null;
  const variant = variantOf(first);
  if (!variant) return { url, text: first };
  const behind = resolveLink(url, variant);
  const text = await read(behind);
  return text == null ? null : { url: behind, text };
}

/** Whether the stream comes in, down to a segment: then a failure is the phone's, which can't play what's in it. */
async function streamReadable(url: string): Promise<boolean> {
  const playlist = await mediaPlaylist(url);
  const segment = playlist && newestSegment(playlist.text);
  if (!segment) return false;
  const link = resolveLink(playlist.url, segment);
  const response = await fetch(link, { headers: { ...streamHeaders, Range: 'bytes=0-0' } }).catch(() => null);
  return !!response?.ok;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A channel in the player: asks the server to play it, starts it again when it fails (`afterFailure`), and leaves it when
 * the player closes. `source` is the stream's address once it shows a picture; `failed` why it can't be played.
 */
export function useLiveStream(player: VideoPlayer, id: string, viewer: string) {
  const [info, setInfo] = useState<LivePlayInfo | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [load, setLoad] = useState({ convert: false, delay: 0 });
  const tries = useRef<Tries>(FIRST_TRY);

  useEffect(() => {
    /** Another load took over, or the player closed. */
    let gone = false;
    /** This load has failed or ended: only its first failure counts. */
    let over = false;
    let playedAt = 0;
    let stall: ReturnType<typeof setTimeout> | undefined;
    const stop = new AbortController();
    const listeners: { remove: () => void }[] = [];

    const give = (reason: string) => {
      over = true;
      setSource(null);
      setFailed(reason);
    };
    const fail = async (reason: string, url?: string) => {
      if (over || gone) return;
      over = true;
      clearTimeout(stall);
      setSource(null);
      const now = tries.current;
      const undecodable = !!url && !now.played && !now.converted && (await streamReadable(url));
      if (gone) return;
      const stable = playedAt > 0 && Date.now() - playedAt > STABLE_MS;
      const next = afterFailure(stable ? { ...now, restarts: 0 } : now, undecodable);
      if (!next) return give(undecodable ? 'This phone can’t play this channel.' : reason);
      tries.current = next.tries;
      setLoad({ convert: next.convert, delay: next.delay });
    };

    const start = async () => {
      await Promise.race([leaving, wait(LEAVE_WAIT_MS)]);
      if (gone) return;
      let next: LivePlayInfo;
      try {
        next = await unwrap(
          fetchClient.GET('/api/livetv/channels/{id}/play', {
            params: { path: { id }, query: { viewer, ...(load.convert && { convert: true }) } },
            signal: stop.signal,
          }),
        );
      } catch (e) {
        if (gone) return;
        // The server's own reason ("All tuners are in use.") is final: asking again gives the same one. An answer
        // without a reason comes from a proxy in front of a server that is down for a moment.
        if (e instanceof ApiError && e.status === 404) give('This channel isn’t there any more.');
        else if (e instanceof ApiError && e.problem?.title) give(e.message);
        else void fail('The server doesn’t answer.');
        return;
      }
      if (gone) return;
      setInfo(next);
      tries.current = { ...tries.current, converted: next.converted };
      if (next.channel.kind === 'Unsupported' || !next.url) return give('This channel’s stream can’t be played.');
      const url = serverUrl(next.url);
      const broken = () => void fail(tries.current.played ? 'The stream stopped.' : 'The channel couldn’t be loaded.', url);
      stall = setTimeout(() => void fail('The channel didn’t start.'), STALL_MS);
      try {
        await player.replaceAsync({ uri: url, headers: streamHeaders, contentType: 'hls', metadata: { title: next.channel.name } });
      } catch {
        return broken();
      }
      if (gone || over) return;
      const follow = (status: VideoPlayerStatus) => {
        if (status === 'error') return broken();
        // The iPhone's player can wait for data forever.
        if (status === 'loading' && playedAt && !over) {
          clearTimeout(stall);
          stall = setTimeout(() => void fail('The stream stopped.'), STALL_MS);
        }
        if (status !== 'readyToPlay' || over) return;
        clearTimeout(stall);
        if (playedAt) return;
        // Android plays the sound alone when it has no decoder for the picture. (The iPhone's answer can be "not known".)
        const pictures = Platform.OS === 'android' && !next.converted ? player.availableVideoTracks : [];
        if (pictures.length && pictures.every((t) => t.isSupported === false)) return broken();
        playedAt = Date.now();
        tries.current = { ...tries.current, played: true };
        setSource(url);
      };
      listeners.push(
        player.addListener('statusChange', ({ status }) => follow(status)),
        player.addListener('playToEnd', () => {
          if (!playedAt || over || gone) return;
          if (player.duration >= SLATE_SECONDS) return give('The broadcast has ended.');
          over = true;
          setLoad({ convert: tries.current.convertAsked, delay: 0 });
        }),
      );
      player.play();
      follow(player.status);
    };

    const timer = setTimeout(() => void start(), load.delay);
    return () => {
      gone = true;
      stop.abort();
      clearTimeout(timer);
      clearTimeout(stall);
      listeners.forEach((l) => l.remove());
    };
  }, [player, id, viewer, load]);

  useEffect(() => () => leave(id, viewer), [id, viewer]);

  /** From the start: after a failure, or when the server has let the stream go meanwhile. */
  const again = useCallback(() => {
    tries.current = FIRST_TRY;
    setFailed(null);
    setSource(null);
    setLoad({ convert: false, delay: 0 });
  }, []);

  return { info, source, failed, again };
}
