import { type AudioMetadata, type AudioPlaylist, type AudioPlaylistStatus, type AudioSource, createAudioPlaylist } from 'expo-audio';
import { Platform } from 'react-native';

import { fetchClient, serverHeaders, serverUrl } from '@/api/client';
import { secondsToTicks } from '@/lib/format';
import { needsConversion } from './codecs';
import { counts, listenedMore } from './play-count';
import * as q from './queue';
import { createActivity, newPlayerId, prepareAudio, showOnLockScreen } from './session';
import { audio, position, takeOver, type Track, yields } from './state';

/**
 * Music: the queue (queue.ts) is ours, and the phone's own playlist holds the part of it around the song that plays. So the
 * next song, and next and previous on the lock screen, don't wait for JavaScript. Only what comes after the playing song is
 * ever changed in that playlist: on the iPhone, any other change starts the song again.
 */

/** Songs the phone's playlist gets before the one that plays (the lock screen's previous) and after it. */
const BEFORE = 20;
const AHEAD = 30;
/** Songs in a row that can't be played before the music stops. */
const MAX_FAILURES = 3;

const player = newPlayerId();
const activity = createActivity();

let list: AudioPlaylist | null = null;
/** The queue's key of each song in the phone's playlist. */
let loaded: number[] = [];
/** Goes up with each load, so what an earlier one still does is dropped. */
let generation = 0;
/** The queue played to its end: the iPhone's playlist is empty then. */
let finished = false;
let failures = 0;
let listened = 0;
let counted = false;
let last = 0;
/** Songs this phone couldn't play as they are. */
const converted = new Set<string>();

const names = (track: Track) => track.artists.map((a) => a.name).join(', ');

function sourceOf(track: Track): AudioSource {
  const convert = converted.has(track.id) || needsConversion(track, Platform.OS);
  return {
    uri: serverUrl(`/api/music/tracks/${track.id}/stream${convert ? '?convert=true' : ''}`),
    headers: serverHeaders(),
    name: track.title,
  };
}

function playlist(): AudioPlaylist {
  if (list) return list;
  const created = createAudioPlaylist({ updateInterval: 500 });
  created.addListener('trackChanged', () => list === created && trackChanged(created));
  created.addListener('playlistStatusUpdate', (status) => list === created && follow(status));
  list = created;
  return created;
}

function drop() {
  list?.destroy();
  list = null;
  loaded = [];
}

const LOCK_SCREEN = { showNextTrack: true, showPreviousTrack: true };

function showTrack(track: Track, activate: boolean) {
  const to = playlist();
  const mine = generation;
  let first = activate;
  const show = (metadata: AudioMetadata) => {
    if (first) to.setActiveForLockScreen(true, metadata, LOCK_SCREEN);
    else to.updateLockScreenMetadata(metadata);
    first = false;
  };
  const still = () => list === to && mine === generation && q.current(audio.get().queue)?.track.id === track.id;
  void showOnLockScreen({ title: track.title, artist: names(track), albumTitle: track.albumTitle }, track.cover, show, still);
}

function newSong() {
  listened = 0;
  counted = false;
  last = 0;
}

/** Plays the queue's song at `index`, with the songs around it in the phone's playlist. */
async function load(index: number) {
  const queue = { ...audio.get().queue, index };
  const playing = q.current(queue);
  if (!playing) return;
  const mine = ++generation;
  finished = false;
  newSong();
  audio.set({ queue, loading: true, error: null });
  position.set({ position: 0, duration: 0 });
  await prepareAudio();
  if (mine !== generation) return;
  const to = playlist();
  to.clear();
  const before = queue.entries.slice(Math.max(0, index - BEFORE), index);
  const around = [...before, playing, ...q.ahead(queue, AHEAD)];
  loaded = around.map((e) => e.key);
  for (const e of around) to.add(sourceOf(e.track));
  if (before.length) to.skipTo(before.length);
  to.loop = queue.repeat === 'one' ? 'single' : 'none';
  showTrack(playing.track, true);
  to.play();
}

/** Brings what comes after the playing song in line with the queue. */
function syncAhead() {
  if (!list || !loaded.length) return;
  const { queue } = audio.get();
  const at = list.currentIndex + 1;
  const wanted = q.ahead(queue, AHEAD);
  const same = at + q.sameUntil(loaded.slice(at), wanted.map((e) => e.key));
  for (let i = loaded.length - 1; i >= same; i--) list.remove(i);
  loaded.length = Math.min(loaded.length, same);
  for (const e of wanted.slice(same - at)) {
    list.add(sourceOf(e.track));
    loaded.push(e.key);
  }
}

/** The phone went to another song: its end, or next or previous on the lock screen. */
function trackChanged(from: AudioPlaylist) {
  const { queue } = audio.get();
  // Read now: the event of an earlier change can arrive after a new load.
  const key = loaded[from.currentIndex];
  const index = queue.entries.findIndex((e) => e.key === key);
  // The same song again is a queue of one with repeat all.
  if (index < 0 || (index === queue.index && queue.entries.length > 1)) return;
  newSong();
  audio.set({ queue: { ...queue, index } });
  position.set({ position: 0, duration: 0 });
  showTrack(queue.entries[index].track, false);
  syncAhead();
}

function follow(status: AudioPlaylistStatus & { error?: unknown }) {
  const state = audio.get();
  const playing = q.current(state.queue)?.track;
  if (state.mode !== 'music' || !playing) return;
  if (status.error) return failed(playing);
  const { currentTime, duration } = status;
  if (status.playing && currentTime > 0) failures = 0;
  // Repeat one: the same song from its start again.
  if (currentTime < 2 && last > 2 && duration > 0 && last > duration - 3) newSong();
  listened = listenedMore(listened, last, currentTime);
  last = currentTime;
  if (!counted && counts(listened, duration)) {
    counted = true;
    fetchClient.POST('/api/music/plays', { body: { trackId: playing.id } }).catch(() => undefined);
  }
  const atEnd = !status.playing && !status.isBuffering && duration > 0 && currentTime >= duration - 0.3;
  if (status.didJustFinish || (atEnd && q.nextIndex(state.queue) == null)) finished = true;
  audio.set({ playing: status.playing, loading: status.isBuffering || (!status.isLoaded && !finished) });
  position.set({ position: finished ? 0 : currentTime, duration });
  activity.report({ player, trackId: playing.id, positionTicks: secondsToTicks(currentTime), paused: !status.playing });
}

/** Tries a song converted by the server, and leaves it out when that fails too. */
function failed(track: Track) {
  const { queue } = audio.get();
  drop(); // Android's player doesn't go on after an error
  if (!converted.has(track.id) && !needsConversion(track, Platform.OS)) {
    converted.add(track.id);
    void load(queue.index);
    return;
  }
  failures += 1;
  const next = q.nextIndex(queue);
  if (next != null && failures < MAX_FAILURES) void load(next);
  else {
    failures = 0;
    audio.set({ playing: false, loading: false, error: 'This song can’t be played.' });
  }
}

/** Plays these songs from the one at `at`; shuffled without one, a random one goes first. */
export function playTracks(tracks: Track[], at: number | null, shuffle = false) {
  const here = tracks.filter((t) => !t.isMissing);
  if (!here.length) return;
  const first = at == null ? null : Math.max(0, here.indexOf(tracks[at]));
  const queue = q.start(here, first, audio.get().queue.repeat, shuffle);
  failures = 0;
  takeOver('music');
  audio.set({ queue });
  void load(queue.index);
}

export function toggleMusic() {
  const { queue, playing } = audio.get();
  if (playing) return list?.pause();
  takeOver('music');
  if (!list || !loaded.length || finished) return void load(Math.max(0, queue.index));
  const playingNow = q.current(queue);
  if (playingNow) showTrack(playingNow.track, true); // the radio may have had the lock screen
  list.play();
}

export function nextSong() {
  const next = q.nextIndex(audio.get().queue);
  if (next == null) return;
  failures = 0;
  // The phone has it ready.
  if (list && !finished && audio.get().playing && loaded.length > list.currentIndex + 1) list.next();
  else void load(next);
}

export function previousSong() {
  const to = q.previousIndex(audio.get().queue, position.get().position);
  if (to == null) seekMusic(0);
  else void load(to);
}

export function seekMusic(seconds: number) {
  if (finished) return;
  last = seconds;
  position.set({ position: seconds });
  void list?.seekTo(seconds);
}

export function jumpTo(key: number) {
  const index = audio.get().queue.entries.findIndex((e) => e.key === key);
  if (index >= 0) void load(index);
}

function change(edit: (queue: q.Queue<Track>) => q.Queue<Track>) {
  audio.set({ queue: edit(audio.get().queue) });
  syncAhead();
}

export function playTracksNext(tracks: Track[]) {
  if (audio.get().queue.index < 0) playTracks(tracks, 0);
  else change((queue) => q.playNext(queue, tracks));
}

export function queueTracks(tracks: Track[]) {
  if (audio.get().queue.index < 0) playTracks(tracks, 0);
  else change((queue) => q.add(queue, tracks));
}

export const removeFromQueue = (key: number) => change((queue) => q.remove(queue, key));
export const toggleShuffle = () => change((queue) => q.toggleShuffle(queue));

export function cycleRepeat() {
  change(q.cycleRepeat);
  if (list) list.loop = audio.get().queue.repeat === 'one' ? 'single' : 'none';
}

/** A heart tapped anywhere shows in the queue too. */
export function markFavorite(id: string, isFavorite: boolean) {
  const { queue } = audio.get();
  const mark = (entries: q.QueueEntry<Track>[]) => entries.map((e) => (e.track.id === id ? { ...e, track: { ...e.track, isFavorite } } : e));
  audio.set({ queue: { ...queue, entries: mark(queue.entries), original: queue.original && mark(queue.original) } });
}

/** Pauses, for a film or a station; the queue stays. */
export function quietMusic() {
  generation++; // a song still on its way doesn't start
  if (!list) return;
  list.pause();
  list.clearLockScreenControls();
  activity.stop();
  audio.set({ playing: false, loading: false });
}

export function endMusic() {
  generation++;
  drop();
  activity.stop();
  finished = false;
}

yields('music', quietMusic);
