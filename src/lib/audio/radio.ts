import { type AudioMetadata, type AudioPlayer, type AudioStatus, createAudioPlayer } from 'expo-audio';

import { fetchClient, serverUrl, unwrap, userAgent } from '@/api/client';
import { createActivity, newPlayerId, prepareAudio, showOnLockScreen } from './session';
import { audio, type Station, takeOver, yields } from './state';

/**
 * Radio: the server makes one stream of a station for everyone who listens, and frees its tuner once nobody does, so the
 * app says when it leaves a station.
 */

/** After a pause this long, the station starts again: live, and the server may have let the stream go. */
const STALE_MS = 60_000;
const NOW_MS = 10_000;
/** The wait before each new try, for each time in a row. The first is at once: Android stops timers in the background. */
const RETRY_MS = [0, 2000, 5000];

const viewer = newPlayerId();
const activity = createActivity();

let player: AudioPlayer | null = null;
/** Goes up with each start and stop, so what an earlier one still does is dropped. */
let generation = 0;
let tries = 0;
let pausedAt = 0;
let askedNow = 0;
/** The stream is in the player: before that, its updates are of the station before. */
let streaming = false;

function thePlayer(): AudioPlayer {
  if (player) return player;
  player = createAudioPlayer(null, { updateInterval: 500 });
  player.addListener('playbackStatusUpdate', follow);
  return player;
}

const leave = (station: Station) =>
  fetchClient
    .POST('/api/radio/stations/{id}/leave', { params: { path: { id: station.id }, query: { viewer } } })
    .catch(() => undefined);

function show(station: Station, text: string | null, activate: boolean) {
  const to = thePlayer();
  const mine = generation;
  let first = activate;
  void showOnLockScreen(
    { title: text ?? station.name, artist: text ? station.name : (station.group ?? undefined) },
    station.logo,
    (metadata: AudioMetadata) => {
      if (first) to.setActiveForLockScreen(true, metadata, { isLiveStream: true });
      else to.updateLockScreenMetadata(metadata);
      first = false;
    },
    () => mine === generation && audio.get().nowText === text,
  );
}

async function start(station: Station) {
  const mine = ++generation;
  streaming = false;
  player?.pause(); // the station before
  audio.set({ station, loading: true, playing: false, error: null });
  try {
    await prepareAudio();
    const info = await unwrap(
      fetchClient.GET('/api/radio/stations/{id}/play', { params: { path: { id: station.id }, query: { viewer } } }),
    );
    if (mine !== generation) return;
    const to = thePlayer();
    // The stream's link has a token of its own: the sign-in token stays out of it.
    to.replace({ uri: serverUrl(info.url), headers: { 'User-Agent': userAgent } });
    streaming = true;
    askedNow = 0;
    show(station, audio.get().nowText, true);
    to.play();
  } catch (e) {
    // The server's own reason, such as a tuner that is busy.
    if (mine === generation) audio.set({ loading: false, playing: false, error: e instanceof Error ? e.message : 'The station can’t play now.' });
  }
}

function follow(status: AudioStatus) {
  const { station, mode } = audio.get();
  if (mode !== 'radio' || !station || !streaming) return;
  if (status.error || status.didJustFinish) return again(station);
  if (status.playing && !status.isBuffering) tries = 0;
  if (!status.playing && audio.get().playing) pausedAt = Date.now();
  audio.set({ playing: status.playing, loading: status.isBuffering || !status.isLoaded });
  activity.report({ player: viewer, stationId: station.id, paused: !status.playing });
  if (status.playing && Date.now() - askedNow > NOW_MS) void readNow(station, status.currentOffsetFromLive ?? 0);
}

/** The stream stopped (another station needed the tuner, the network went): asks for it again, or says why not. */
function again(station: Station) {
  const delay = RETRY_MS[tries];
  if (delay == null) {
    generation++;
    streaming = false;
    audio.set({ playing: false, loading: false, error: 'The station stopped.' });
    return;
  }
  tries += 1;
  streaming = false;
  audio.set({ playing: false, loading: true });
  if (!delay) return void start(station);
  const mine = ++generation;
  setTimeout(() => mine === generation && void start(station), delay);
}

/** What was on at the moment that plays, `behind` seconds before live. */
async function readNow(station: Station, behind: number) {
  askedNow = Date.now();
  const mine = generation;
  const { data } = await fetchClient.GET('/api/radio/stations/{id}/now', { params: { path: { id: station.id } } }).catch(() => ({ data: undefined }));
  if (!data || mine !== generation) return;
  const moment = Date.now() - behind * 1000;
  const text = (data.entries.findLast((e) => Date.parse(e.at) <= moment) ?? data.entries.at(-1))?.text ?? null;
  if (text === audio.get().nowText) return;
  audio.set({ nowText: text });
  show(station, text, false);
}

export function playStation(station: Station) {
  const { station: before, mode } = audio.get();
  if (before && before.id !== station.id && mode === 'radio') void leave(before);
  takeOver('radio');
  tries = 0;
  audio.set({ nowText: station.nowPlaying });
  void start(station);
}

export function toggleRadio() {
  const { station, playing, loading, error } = audio.get();
  if (!station) return;
  if (playing) return player?.pause();
  if (loading && !error) return stopRadio();
  if (!streaming || error || Date.now() - pausedAt > STALE_MS) return playStation(station);
  player?.play();
}

/** Stops it and frees the station; the bar goes back to the music's queue when there is one. */
export function stopRadio() {
  endRadio();
  audio.set({ mode: audio.get().queue.entries.length ? 'music' : null, station: null, nowText: null, playing: false, loading: false, error: null });
}

export function endRadio() {
  generation++;
  streaming = false;
  const { station } = audio.get();
  if (station) void leave(station);
  activity.stop();
  if (!player) return;
  player.pause();
  player.clearLockScreenControls();
  player.replace(null);
}

yields('radio', () => audio.get().station && stopRadio());
