import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useEvent } from 'expo';
import { router } from 'expo-router';
import { useVideoPlayer, type VideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, PixelRatio, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { $api, ApiError, fetchClient, type PlaybackInfo, serverHeaders, serverUrl, unwrap } from '@/api/client';
import { OptionsPanel, type Section } from '@/components/player/options-panel';
import { SeekBar } from '@/components/player/seek-bar';
import { DiscSubtitles, useDiscUnits } from '@/components/player/disc-subtitles';
import { PictureSubtitles, usePictureUnits } from '@/components/player/picture-subtitles';
import { SubtitleOverlay } from '@/components/player/subtitle-overlay';
import { UpNext } from '@/components/player/up-next';
import { useActivity } from '@/components/player/use-activity';
import { usePreview } from '@/components/player/use-preview';
import { useSubtitleCues } from '@/components/player/use-subtitle-cues';
import { autoStart, useAutoQuality } from '@/components/player/use-auto-quality';
import { useTapSeek } from '@/components/player/use-tap-seek';
import { Button, ErrorText, Loading } from '@/components/ui';
import type { Download } from '@/lib/download-state';
import { savedSegments, videoPath } from '@/lib/downloads';
import { reportProgress } from '@/lib/watch-sync';
import { frameRect } from '@/lib/disc/picture-rect';
import { useFeature } from '@/lib/features';
import { clock, episodeLabel } from '@/lib/format';
import { type Plan, plannedMethods, type Quality, qualityChoices } from '@/lib/plan';
import { store, stored } from '@/lib/preferences';
import { inStream, isConverted, type Method, needsKeyframe, streamPath, streamQuery } from '@/lib/stream';
import {
  choiceOf,
  type DiscSubtitle,
  discSubtitleStart,
  drawn,
  startSubtitle,
  type SubtitleChoice,
  usable,
} from '@/lib/subtitle-choice';
import { colors, radius, space, text } from '@/theme';
import { transfers } from '../../../modules/downloads';
import { mediaCapabilities } from '../../../modules/media-caps';

/** Without data this long, the next method is tried. */
const STALL_MS = 15_000;
const PROGRESS_EVERY_MS = 10_000;
const HIDE_CONTROLS_MS = 4_000;
/** A converted stream paused this long restarts on play: the server ends a copy that can't write for 10 minutes… */
const LONG_PAUSE_MS = 9 * 60_000;
/** …and a transcode after 3 (it holds the GPU); restarting is quick. */
const TRANSCODE_LONG_PAUSE_MS = 2.5 * 60_000;

/** The iPhone plays converted streams only as HLS: its player doesn't play an MP4 without an end. */
const ONLY_HLS = Platform.OS === 'ios';
/** Android's home bar (its pill): hidden in the player, so it has no inset there, but its gesture still works. */
const HOME_BAR = Platform.OS === 'android' ? 24 : 0;
/** Read ahead of an HLS stream (seconds): the server makes about a minute, and keeps what was played for two. */
const HLS_BUFFER = 50;

/** What the stream is asked for: changing any of it starts a new one, and so does a seek that the player can't make. */
type Attempt = {
  index: number;
  start: number;
  audioIndex: number | null;
  burn: string | null;
  quality: Quality;
  /** What Auto plays (quality Auto only): "auto" for the film as it is, or a size for the connection or mobile data. */
  level: Quality;
  /** A DVD title's angle (1 without angle blocks). */
  angle: number;
};

/** Outside the component: the player is the native object, not React state. */
function setTime(player: VideoPlayer, seconds: number) {
  player.currentTime = seconds;
}

/** A track of the file itself (a download's): picked by its place among the file's audio tracks. */
async function setAudioTrack(player: VideoPlayer, place: number): Promise<boolean> {
  if (transfers?.selectAudio) return transfers.selectAudio(player, place).catch(() => false);
  const track = player.availableAudioTracks[place];
  if (!track) return false;
  player.audioTrack = track;
  return true;
}

function endStream(stream: string) {
  void fetchClient.DELETE('/api/streams/{stream}', { params: { path: { stream } } }).catch(() => undefined);
}

const newSession = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function Failure({
  message,
  onBack = () => router.back(),
  retry,
}: {
  message: string;
  onBack?: () => void;
  /** Another way on than Back ("Main menu"). */
  retry?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.center}>
      <ErrorText>{message}</ErrorText>
      {retry && <Button title={retry.label} onPress={retry.onPress} />}
      <Button title="Back" variant="secondary" onPress={onBack} />
    </View>
  );
}

/** The file on the phone: played as it is, every audio track in it, the text subtitles saved beside it. */
const LOCAL_PLAN: Plan = { methods: ['direct'] as Method[] };

/** A DVD title played from the disc's page: the disc's choices to start with, and where it goes next. */
export type DiscPlayback = {
  /** The audio track to start with (its index in the playback info), as the disc's player chose. */
  audio: number | null;
  /** The angle its angle blocks start at, as the disc's player chose. */
  angle: number;
  /** The disc's subtitles: its stream, and whether they're on (off: only its forced lines show). */
  subtitle: { stream: number; shown: boolean } | null;
  /** The main title keeps the film's resume point; other titles report nothing. */
  reportProgress: boolean;
  /** The viewer picked another audio track, subtitles or angle: the disc keeps it. */
  onTracks: (tracks: { audio: number | null; angle: number; subtitle: { stream: number; shown: boolean } | null }) => void;
  onEnded: () => void;
  onMenu: (position: number) => void;
  onBack: (position: number) => void;
};

/**
 * [local]: the download to play. [online]: the server's playback info for it, when the server answered with the same
 * version (Up next comes from it). [playing]: a DVD title played from the disc's page (its menus, what comes next).
 */
export function Player({
  info,
  start,
  local,
  online,
  playing,
}: {
  info: PlaybackInfo;
  start: number;
  local?: Download;
  online?: PlaybackInfo;
  playing?: DiscPlayback;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [caps] = useState(mediaCapabilities);
  const qualities = local ? [] : qualityChoices(info);
  const defaultAudio =
    (playing?.audio != null && info.audio.some((a) => a.index === playing.audio)
      ? playing.audio
      : (info.audio.find((a) => a.isDefault) ?? info.audio[0])?.index) ?? null;
  // A DVD's title: transcoded from the disc, its own subtitles drawn by the app.
  const disc = info.disc ?? null;
  // A Blu-ray's video besides the film: it plays like a file, with this title on every request.
  const blurayTitle = (useFeature('disc-extras') && info.blurayTitle) || undefined;
  // Picture subtitles (PGS, DVD) the app draws itself when the server sends them as pictures; a download draws the ones
  // saved beside it.
  const serverPictures = useFeature('picture-subtitles');
  const drawsPictures = !!local || serverPictures;
  // Subtitles the app draws (text, pictures), and other picture subtitles when the server can burn them in; a disc's
  // own, drawn here.
  const subtitleTracks = disc
    ? info.subtitles.filter((t) => t.discStream != null && (!local || !!local.subtitles?.[t.key]))
    : local
      ? info.subtitles.filter((t) => drawn(t, true) && !!local.subtitles?.[t.key])
      : info.subtitles.filter((t) => usable(t, drawsPictures) && (drawn(t, drawsPictures) || info.canTranscode));
  const [first] = useState(() => {
    const audioLanguage = info.audio.find((a) => a.index === defaultAudio)?.language;
    const preferred = stored('subtitles', 'off');
    const track = disc
      ? undefined
      : startSubtitle(subtitleTracks, info.showSubtitles ?? null, preferred, audioLanguage, drawsPictures);
    const discSub = disc ? discSubtitleStart(subtitleTracks, playing?.subtitle, preferred, audioLanguage) : null;
    const saved = stored('quality', 'auto') as Quality;
    return { track, discSub, quality: (qualities as string[]).includes(saved) ? saved : 'auto' };
  });
  const [session] = useState(newSession);
  const screen = [
    PixelRatio.getPixelSizeForLayoutSize(Math.max(width, height)),
    PixelRatio.getPixelSizeForLayoutSize(Math.min(width, height)),
  ] as const;
  // Auto's start: a stream from the server (a download or a DVD title plays as it is).
  const [start0] = useState(() => (local || disc ? { level: 'auto' as Quality, test: false } : autoStart(info, screen)));
  const [attempt, setAttempt] = useState<Attempt>({
    index: 0,
    start,
    audioIndex: defaultAudio,
    burn: first.track && !drawn(first.track, drawsPictures) ? first.track.key : null,
    quality: first.quality,
    level: start0.level,
    angle: playing?.angle ?? disc?.angle ?? 1,
  });
  /** The size the stream is asked for: the one picked, or Auto's. */
  const sizeOf = (a: Attempt): Quality => (a.quality === 'auto' ? a.level : a.quality);
  /** Converted streams come as HLS, or from an older server as one MP4 (which the iPhone can't play). */
  const hls = useFeature('hls-streams');
  const planFor = useCallback(
    (a: Attempt): Plan => {
      if (local) return LOCAL_PLAN;
      const planned = plannedMethods(info, caps, { ...a, quality: a.quality === 'auto' ? a.level : a.quality });
      if (!ONLY_HLS || hls || !planned.methods.length) return planned;
      const methods = planned.methods.filter((m) => !isConverted(m));
      return methods.length ? { methods } : { methods, reason: 'Update the server to play this on an iPhone.' };
    },
    [local, info, caps, hls],
  );
  const plan = planFor(attempt);
  const method = plan.methods[attempt.index];
  // Up next needs the server (the next episode may not be on the phone).
  const nextEpisode = playing ? null : local ? (online?.nextEpisode ?? null) : info.nextEpisode;
  /** A download's audio track, picked in the player (its tracks are in the file, in the same order as info.audio). */
  const [localAudio, setLocalAudio] = useState(() => Math.max(0, info.audio.findIndex((a) => a.index === defaultAudio)));
  /** The subtitles the app draws: text (as cues) or pictures. */
  const [subtitle, setSubtitle] = useState<string | null>(first.track && drawn(first.track, drawsPictures) ? first.track.key : null);
  const subtitleTrack = info.subtitles.find((t) => t.key === subtitle);
  const [discSub, setDiscSub] = useState<DiscSubtitle | null>(first.discSub);
  const [failed, setFailed] = useState<string | null>(null);
  const [controls, setControls] = useState(true);
  const [panel, setPanel] = useState<'subtitles' | 'audio' | 'settings' | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [upNext, setUpNext] = useState<false | 'credits' | 'ended'>(false);
  /** Bumped by every press on the controls: the time until they hide starts again. */
  const [touched, setTouched] = useState(0);

  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.25;
    if (ONLY_HLS) p.bufferOptions = { preferredForwardBufferDuration: HLS_BUFFER };
  });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  /** The attempt whose stream the player has: until then its time and errors are those of the stream before. */
  const [loaded, setLoaded] = useState<Attempt | null>(null);
  // Film time = offset + the player's time: converted streams start at 0, at the keyframe or time they really start at.
  // `reached`: how far (player's time) it has loaded: an HLS stream can jump in that (`inStream`).
  const playingNow = useRef<{ attempt: Attempt; offset: number; reached: number; hls: boolean } | null>(null);
  const [time, setTimeOf] = useState<{ attempt: Attempt; film: number } | null>(null);
  useEffect(() => {
    const sub = player.addListener('timeUpdate', ({ currentTime, bufferedPosition }) => {
      const now = playingNow.current;
      if (now && bufferedPosition > now.reached) now.reached = bufferedPosition;
      setTimeOf(now && { attempt: now.attempt, film: now.offset + currentTime });
    });
    return () => sub.remove();
  }, [player]);
  const position = time?.attempt === attempt ? time.film : attempt.start;
  const positionRef = useRef(position);
  const playingRef = useRef(playing);
  useEffect(() => {
    playingRef.current = playing;
  });
  // Whether this attempt's stream has played (reached readyToPlay).
  const started = useRef(false);
  // Whether the viewer wants it playing (not paused): buffering then is a stall.
  const wanted = useRef(true);
  // Auto: where it starts, and its level as the connection (or mobile data) changes. A download or a DVD title plays as it is.
  const auto = useAutoQuality({
    player,
    info,
    enabled: !local && !disc && attempt.quality === 'auto',
    test: start0.test,
    level: attempt.level,
    setLevel: (level, restart) =>
      setAttempt((a) => (restart ? { ...a, level, index: 0, start: positionRef.current } : { ...a, level })),
    status,
    attempt,
    wanted: () => wanted.current,
    screen,
  });
  useEffect(() => {
    started.current = false;
  }, [attempt]);
  useEffect(() => {
    positionRef.current = position;
  }, [position]);

  // A failure or a stall moves on to the next method, from where it got to.
  const next = useCallback(
    (reason: string) => {
      setAttempt((a) => {
        if (a.index + 1 >= planFor(a).methods.length) {
          setFailed(reason);
          return a;
        }
        return { ...a, index: a.index + 1, start: positionRef.current };
      });
    },
    [planFor],
  );

  // The server keeps an HLS stream until the app says it's done (or nobody asks for more for minutes).
  const hlsStream = useRef<string | null>(null);
  useEffect(() => () => void (hlsStream.current && endStream(hlsStream.current)), []);

  // Load the stream for this attempt.
  useEffect(() => {
    if (!method || !auto.ready) return;
    const box = {
      width: PixelRatio.getPixelSizeForLayoutSize(Math.max(width, height)),
      height: PixelRatio.getPixelSizeForLayoutSize(Math.min(width, height)),
    };
    let start = attempt.start;
    const options = () => ({
      start,
      session,
      audio: method === 'direct' ? undefined : (attempt.audioIndex ?? undefined),
      box,
      quality: sizeOf(attempt) === 'auto' ? undefined : sizeOf(attempt),
      burn: attempt.burn,
      title: disc?.title ?? blurayTitle,
      angle: attempt.angle,
    });
    let cancelled = false;
    const stop = new AbortController();
    let waiting: { remove: () => void } | undefined;
    const begin = () => {
      if (method === 'direct' && attempt.start > 0) setTime(player, attempt.start);
      wanted.current = true;
      player.play();
    };
    const load = async () => {
      const metadata = { title: info.title };
      const path = local && videoPath(local);
      if (path) return player.replaceAsync({ uri: `file://${path}`, contentType: 'progressive', metadata });
      if (needsKeyframe(method) && start > 0) {
        const { data } = await fetchClient.GET('/api/files/{id}/keyframe', {
          params: { path: { id: info.fileId }, query: { t: start, ...(blurayTitle && { title: blurayTitle }) } },
          signal: stop.signal,
        });
        if (cancelled) return;
        if (data) start = data.time;
      }
      if (!hls || !isConverted(method)) {
        const uri = serverUrl(streamPath(info.fileId, method, options()));
        return player.replaceAsync({ uri, headers: serverHeaders(), contentType: 'progressive', metadata });
      }
      // The server ends the stream before this one: the player lets go of it first.
      player.replace(null);
      const stream = await unwrap(
        fetchClient.POST('/api/files/{id}/hls', {
          params: { path: { id: info.fileId }, query: streamQuery(method, options()) },
          signal: stop.signal,
        }),
      );
      if (cancelled) return endStream(stream.id);
      hlsStream.current = stream.id;
      return player.replaceAsync({ uri: serverUrl(stream.url), headers: serverHeaders(), contentType: 'hls', metadata });
    };
    load().then(
      () => {
        if (cancelled) return;
        playingNow.current = { attempt, offset: isConverted(method) ? start : 0, reached: 0, hls: hls && isConverted(method) };
        setLoaded(attempt);
        // A download's seek index comes after its header (a fragmented MP4): a seek before the player has read it can
        // leave it loading nothing, so a download seeks once it's ready.
        if (!local || attempt.start <= 0 || player.status === 'readyToPlay') return begin();
        waiting = player.addListener('statusChange', ({ status: next }) => {
          if (next !== 'readyToPlay') return;
          waiting?.remove();
          if (!cancelled) begin();
        });
      },
      (e: unknown) => {
        if (!cancelled) next(e instanceof ApiError ? e.message : 'The server doesn’t answer.');
      },
    );
    return () => {
      cancelled = true;
      playingNow.current = null;
      stop.abort();
      waiting?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, auto.ready]);

  /** The same stream again from where it got to (after a long pause, or when it broke off after playing). */
  const restart = useCallback(() => setAttempt((a) => ({ ...a, start: positionRef.current })), []);
  /** New audio, subtitles burned in or a size: planned afresh, from where it got to. */
  const change = (options: Partial<Pick<Attempt, 'audioIndex' | 'burn' | 'quality' | 'level' | 'angle'>>) =>
    setAttempt((a) => ({ ...a, ...options, index: 0, start: positionRef.current }));

  useEffect(() => {
    if (status !== 'error' || loaded !== attempt || failed) return;
    // A stream that played and then broke off (the server let it go while the phone slept) starts again as it was.
    if (started.current) restart();
    else next(error?.message ?? 'This can’t be played on this phone.');
  }, [status, error, next, restart, loaded, attempt, failed]);
  // Only before a stream first plays: buffering later isn't a reason to give it up.
  useEffect(() => {
    if (status === 'readyToPlay' && loaded === attempt) started.current = true;
    if (started.current || failed) return;
    const timer = setTimeout(() => next('The stream didn’t start.'), STALL_MS);
    return () => clearTimeout(timer);
  }, [status, attempt, next, loaded, failed]);

  // Progress: every 10 s while playing, on pause, when the app goes to the background, and on leaving. Once the end
  // has been reported nothing more is sent, so a late report can't bring the resume point back.
  const ended = useRef(false);
  // A disc's other titles (its extras) keep no resume point: only its main title is the film.
  const reportsProgress = playing ? playing.reportProgress : !blurayTitle && (!disc || disc.isMain);
  const report = useCallback(
    async (end = false) => {
      if (!reportsProgress || ended.current || (positionRef.current < 1 && !end)) return;
      if (end) ended.current = true;
      // Kept on the phone when the server doesn't answer, and sent when it does (a download watched offline, a stream
      // whose connection dropped); a download's own resume point follows at once.
      await reportProgress(info.itemId, positionRef.current, end);
    },
    [info.itemId, reportsProgress],
  );
  useEffect(() => {
    if (!isPlaying) {
      void report();
      return;
    }
    const timer = setInterval(() => void report(), PROGRESS_EVERY_MS);
    return () => clearInterval(timer);
  }, [isPlaying, report]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state !== 'active' && void report());
    return () => sub.remove();
  }, [report]);
  // On leaving: the last report, then what shows progress (Home, the item page) is fetched again.
  useEffect(() => () => void report().finally(() => queryClient.invalidateQueries()), [report, queryClient]);
  useEffect(() => {
    // The player also says it ended while it swaps its empty first source for the stream: only the end of a stream
    // that played, near the end of the film, is the end.
    const sub = player.addListener('playToEnd', () => {
      if (!started.current || positionRef.current < Math.min(info.duration * 0.9, info.duration - 30)) return;
      void report(true);
      if (playingRef.current) playingRef.current.onEnded();
      else if (nextEpisode) setUpNext('ended');
      else router.back();
    });
    return () => sub.remove();
  }, [player, report, info.duration, nextEpisode]);

  // The system's Back on a disc's title goes back through the disc, as the Back button does.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!playingRef.current) return false;
      playingRef.current.onBack(positionRef.current);
      return true;
    });
    return () => sub.remove();
  }, []);

  // A disc keeps what the viewer picks (its menus and Resume see it); its own choice to start with isn't news to it.
  const tracksTold = useRef(false);
  const told = local ? (info.audio[localAudio]?.index ?? null) : attempt.audioIndex;
  useEffect(() => {
    if (!tracksTold.current) {
      tracksTold.current = true;
      return;
    }
    playingRef.current?.onTracks({
      audio: told,
      angle: attempt.angle,
      subtitle: discSub ? { stream: discSub.stream, shown: !discSub.forcedOnly } : null,
    });
  }, [told, attempt.angle, discSub]);

  useActivity({ player: session, itemId: info.itemId, paused: !isPlaying, method, position: () => positionRef.current });

  // A long pause: the server lets the converted stream go, so play starts it again where it was.
  const pausedAt = useRef<number | null>(null);
  useEffect(() => {
    pausedAt.current = isPlaying ? null : Date.now();
  }, [isPlaying]);
  function streamGone() {
    const idle = pausedAt.current == null ? 0 : Date.now() - pausedAt.current;
    return !!method && isConverted(method) && idle > (method === 'transcode' ? TRANSCODE_LONG_PAUSE_MS : LONG_PAUSE_MS);
  }
  function resume() {
    wanted.current = true;
    if (streamGone()) restart();
    else player.play();
  }

  // An episode's intro and end credits (from chapters, else found by the server; asked again until it's done).
  const segments = $api.useQuery(
    'get',
    '/api/files/{id}/segments',
    { params: { path: { id: info.fileId } } },
    { retry: false, enabled: !local && !disc, refetchInterval: (q) => (q.state.data && !q.state.data.complete ? 15_000 : false) },
  );
  const [savedSpans] = useState(() => (local ? savedSegments(local) : null));
  const segmentData = local ? savedSpans : segments.data;
  const intro = segmentData?.intro ?? null;
  const inIntro = !!intro && position >= intro.start && position < intro.end - 1;
  // Up next comes up when the end credits start (once, until playback goes back before them).
  const credits = nextEpisode ? (segmentData?.credits?.start ?? null) : null;
  const creditsShown = useRef(false);
  useEffect(() => {
    if (credits == null) return;
    if (position < credits - 5) creditsShown.current = false;
    else if (position >= credits && isPlaying && !creditsShown.current) {
      creditsShown.current = true;
      setUpNext('credits');
    }
  }, [position, credits, isPlaying]);
  function playNext() {
    if (!nextEpisode) return;
    // From the credits the episode hasn't ended yet: it counts as watched.
    void report(true).finally(() => router.replace({ pathname: '/play/[id]', params: { id: nextEpisode.id } }));
  }

  const cues = useSubtitleCues(info, subtitleTrack?.text ? subtitle : null, local);
  const pictures = usePictureUnits({
    fileId: info.fileId,
    trackKey: subtitleTrack && !subtitleTrack.text ? subtitleTrack.key : null,
    title: blurayTitle,
    local,
  });
  // A disc's previews are of its film.
  const preview = usePreview(info.fileId, !blurayTitle && (!disc || disc.isMain), local);
  const discUnits = useDiscUnits({
    fileId: info.fileId,
    title: disc?.title ?? '',
    angle: attempt.angle,
    stream: disc ? (discSub?.stream ?? null) : null,
    from: () => positionRef.current,
    local,
    trackKey: subtitleTracks.find((t) => t.discStream === discSub?.stream)?.key ?? null,
  });
  // Black bars inside the video go off the screen where it has room for a larger picture (not with subtitles the server
  // draws into them).
  const area = attempt.burn ? null : (preview?.picture ?? null);
  // Where the video's frame is on the screen, for what's drawn over it.
  // (A file on the phone has no current track, its one track is among those available once it's ready.)
  const { videoTrack: changed } = useEvent(player, 'videoTrackChange', { videoTrack: player.videoTrack });
  const videoTrack = changed ?? (status === 'readyToPlay' ? (player.videoTrack ?? player.availableVideoTracks[0]) : null);
  // Between two streams there's no track: the last one's shape stays, so the picture keeps its size.
  const [aspect, setAspect] = useState(0);
  const trackAspect = videoTrack?.size.height ? videoTrack.size.width / videoTrack.size.height : aspect;
  if (trackAspect !== aspect) setAspect(trackAspect);
  const picture = frameRect(width, height, aspect, area);

  // The controls hide after a few seconds without a touch while playing.
  useEffect(() => {
    if (!controls || !isPlaying || scrub != null || panel || upNext) return;
    const timer = setTimeout(() => setControls(false), HIDE_CONTROLS_MS);
    return () => clearTimeout(timer);
  }, [controls, isPlaying, scrub, panel, upNext, touched]);

  /** Whether a seek moves the player's playhead: in the file as it is, or near the playhead of an HLS stream. */
  function canJump(to: number) {
    if (!method) return false;
    if (!isConverted(method)) return true;
    const now = playingNow.current;
    return !!now?.hls && now.attempt === attempt && !streamGone() && inStream(to, now);
  }

  function seek(target: number) {
    setTouched((n) => n + 1);
    const to = Math.min(Math.max(0, target), Math.max(0, info.duration - 1));
    if (!method) return;
    if (canJump(to)) {
      setTime(player, to - (playingNow.current?.offset ?? 0));
      auto.jumped();
      return;
    }
    setAttempt((a) => ({ ...a, start: to }));
  }

  // Double taps on a side of the picture skip 10 s (at once where the player can jump; a new stream where they end).
  const taps = useTapSeek({
    width,
    duration: info.duration,
    position: () => positionRef.current,
    immediate: canJump,
    toggle: () => setControls((c) => !c),
    // Controls that are up stay up while tapping; hidden ones stay hidden.
    onStep: () => setTouched((n) => n + 1),
    seek,
  });

  // A pick is kept for the show (for its next episodes, on any device) and for this phone (for anything else).
  const keeping = useRef<Promise<unknown>>(Promise.resolve());
  function chooseSubtitle(key: string | null) {
    const track = key ? info.subtitles.find((t) => t.key === key) : undefined;
    if (disc) {
      // Drawn here: only what's drawn changes. Off leaves the disc's forced lines of the stream it was on.
      if (!track) store('subtitles', 'off');
      else if (track.language) store('subtitles', track.language);
      setDiscSub((d) => (track?.discStream != null ? { stream: track.discStream, forcedOnly: false } : d && { ...d, forcedOnly: true }));
      return;
    }
    if (info.kind === 'Episode' && info.seriesId) {
      const choice: SubtitleChoice = choiceOf(track);
      keeping.current = keeping.current
        .then(() => fetchClient.POST('/api/playback/subtitles', { body: { itemId: info.itemId, choice } }))
        .catch(() => undefined);
    }
    if (!track) store('subtitles', 'off');
    else if (track.language) store('subtitles', track.language);
    if (track && !drawn(track, drawsPictures)) {
      // A picture subtitle the app can't draw: the server draws it in (a transcode from here).
      setSubtitle(null);
      if (attempt.burn !== track.key) change({ burn: track.key });
      return;
    }
    setSubtitle(key);
    if (attempt.burn) change({ burn: null });
  }

  /** Back: a disc's title goes back through the disc (it keeps where it was). */
  function leave() {
    if (playing) playing.onBack(positionRef.current);
    else router.back();
  }

  if (failed || !method)
    return <Failure message={failed ?? plan.reason ?? 'This can’t be played in the app.'} onBack={playing ? leave : undefined} />;

  const shown = scrub ?? position;
  const title = info.seriesTitle
    ? `${info.seriesTitle} · ${[episodeLabel(info), info.title].filter(Boolean).join(' ')}`
    : info.title;
  // Over the home bar: a drag that starts near it goes to the home screen.
  const edge = Math.max(insets.bottom, HOME_BAR);
  const overControls = edge + 72;
  const sides = { paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg };
  const subtitleShown = disc
    ? discSub && !discSub.forcedOnly
      ? (subtitleTracks.find((t) => t.discStream === discSub.stream)?.key ?? null)
      : null
    : (subtitle ?? attempt.burn);
  // A download has its first angle only.
  const angles = local ? 1 : (disc?.angles ?? 1);

  const sections: Section[] =
    panel === 'subtitles'
      ? [
          {
            title: 'Subtitles',
            options: [{ key: 'off', label: 'Off' }, ...subtitleTracks.map((t) => ({ key: t.key, label: t.label }))],
            selected: subtitleShown ?? 'off',
            onSelect: (key) => chooseSubtitle(key === 'off' ? null : key),
          },
        ]
      : panel === 'audio'
        ? [
            {
              title: 'Audio',
              options: info.audio.map((a) => ({ key: String(a.index), label: a.label })),
              selected: local ? String(info.audio[localAudio]?.index) : String(attempt.audioIndex),
              onSelect: (key) => {
                if (!local) return change({ audioIndex: Number(key) });
                const i = info.audio.findIndex((a) => String(a.index) === key);
                void setAudioTrack(player, i).then((on) => on && setLocalAudio(i));
              },
            },
          ]
        : [
            ...(qualities.length
              ? [
                  {
                    title: 'Quality',
                    options: [
                      // "Auto · 480p" while Auto plays a smaller size (for the connection or mobile data).
                      { key: 'auto', label: 'Auto', detail: attempt.quality === 'auto' && attempt.level !== 'auto' ? `${attempt.level}p` : undefined },
                      ...qualities.map((q) => ({ key: q, label: `${q}p` })),
                    ],
                    selected: attempt.quality,
                    onSelect: (key: string) => {
                      store('quality', key);
                      // Auto picked: the best it may play (on mobile data, the limit), and it follows the connection from there.
                      change(key === 'auto' ? { quality: 'auto', level: auto.levels[0].quality } : { quality: key as Quality });
                    },
                  },
                ]
              : []),
            ...(angles > 1
              ? [
                  {
                    title: 'Angle',
                    options: Array.from({ length: angles }, (_, i) => ({ key: String(i + 1), label: `Angle ${i + 1}` })),
                    selected: String(attempt.angle),
                    onSelect: (key: string) => change({ angle: Number(key) }),
                  },
                ]
              : []),
          ];

  return (
    <Pressable style={styles.page} onPress={taps.onPress}>
      {/* The video view never gets touches: as a native view it would take a finger's tap (one that moves a little) for
          itself, and the controls wouldn't come back. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <VideoView
          player={player}
          style={
            area && picture.width > 0
              ? { position: 'absolute', left: picture.x, top: picture.y, width: picture.width, height: picture.height }
              : StyleSheet.absoluteFill
          }
          nativeControls={false}
          contentFit="contain"
        />
      </View>
      {status !== 'readyToPlay' && (
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
          <Loading />
          {auto.checking && <Text style={styles.checking}>Checking the connection…</Text>}
        </View>
      )}
      {controls && (
        <View style={[StyleSheet.absoluteFill, styles.overlay]}>
          <View style={[styles.top, sides]}>
            <Pressable onPress={leave} hitSlop={10} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={26} color={colors.text} />
            </Pressable>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {playing && (
              <Pressable
                // The progress is reported as this player goes: waiting for it keeps the menu away when the server
                // can't be reached (an iPhone gives it a minute).
                onPress={() => playing.onMenu(positionRef.current)}
                hitSlop={10}
                style={styles.discMenu}
                accessibilityLabel="Disc menu">
                <MaterialIcons name="album" size={22} color={colors.text} />
                <Text style={styles.discMenuText}>Disc menu</Text>
              </Pressable>
            )}
            {subtitleTracks.length > 0 && (
              <Pressable onPress={() => setPanel('subtitles')} hitSlop={10} accessibilityLabel="Subtitles">
                <MaterialIcons name={subtitleShown ? 'closed-caption' : 'closed-caption-off'} size={26} color={colors.text} />
              </Pressable>
            )}
            {info.audio.length > 1 && (
              <Pressable onPress={() => setPanel('audio')} hitSlop={10} accessibilityLabel="Audio">
                <Ionicons name="headset-outline" size={24} color={colors.text} />
              </Pressable>
            )}
            {(qualities.length > 0 || angles > 1) && (
              <Pressable onPress={() => setPanel('settings')} hitSlop={10} accessibilityLabel="Quality">
                <Ionicons name="settings-outline" size={24} color={colors.text} />
              </Pressable>
            )}
          </View>
          <View style={styles.middle}>
            <Pressable onPress={() => seek(position - 10)} hitSlop={12} accessibilityLabel="Back 10 seconds">
              <Ionicons name="play-back" size={30} color={colors.text} />
            </Pressable>
            <Pressable
              onPress={() => {
                setTouched((n) => n + 1);
                if (isPlaying) {
                  wanted.current = false;
                  player.pause();
                } else resume();
              }}
              hitSlop={12}
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
              <Ionicons name={isPlaying ? 'pause' : 'play'} size={48} color={colors.text} />
            </Pressable>
            <Pressable onPress={() => seek(position + 30)} hitSlop={12} accessibilityLabel="Forward 30 seconds">
              <Ionicons name="play-forward" size={30} color={colors.text} />
            </Pressable>
          </View>
          <View style={[styles.bottom, sides, { paddingBottom: edge + space.lg }]}>
            <Text style={styles.time}>{clock(shown)}</Text>
            <SeekBar
              duration={info.duration}
              position={shown}
              chapters={info.chapters.map((c) => c.start)}
              tip={scrub}
              preview={preview}
              onScrub={setScrub}
              onSeek={(to) => {
                setScrub(null);
                seek(to);
              }}
            />
            <Text style={styles.time}>{clock(info.duration)}</Text>
          </View>
        </View>
      )}
      <SubtitleOverlay cues={cues.cues} time={position} bottom={controls ? overControls : 20} />
      {disc && discSub && info.video && (
        <DiscSubtitles
          {...discUnits}
          time={position}
          forcedOnly={discSub.forcedOnly}
          picture={picture}
          storage={{ width: info.video.width ?? 720, height: info.video.height ?? 576 }}
          box={{ width, height }}
        />
      )}
      {subtitleTrack && !subtitleTrack.text && (
        <PictureSubtitles
          units={pictures.units}
          frame={pictures.frame}
          time={position}
          video={{ width: info.video?.width ?? 1920, height: info.video?.height ?? 1080 }}
          picture={picture}
          box={{ width, height }}
        />
      )}
      {(cues.error ?? pictures.error) && (
        <Text style={[styles.notice, { bottom: controls ? overControls : 20 }]}>{cues.error ?? pictures.error}</Text>
      )}
      {inIntro && !upNext && intro && (
        <Pressable
          style={[styles.skip, { bottom: controls ? overControls : 20, right: insets.right + space.xl }]}
          onPress={() => seek(intro.end)}>
          <Text style={styles.skipText}>Skip intro</Text>
          <Ionicons name="play-skip-forward" size={16} color={colors.text} />
        </Pressable>
      )}
      {upNext && nextEpisode && (
        <UpNext
          next={nextEpisode}
          // Paused during the credits, the countdown waits too; once the episode has ended it runs.
          paused={upNext === 'credits' && !isPlaying}
          bottom={overControls}
          onPlay={playNext}
          onCancel={() => (upNext === 'ended' ? router.back() : setUpNext(false))}
        />
      )}
      {taps.streak && (
        <View
          style={[styles.skipped, taps.streak.side < 0 ? { left: insets.left + width / 12 } : { right: insets.right + width / 12 }]}
          pointerEvents="none">
          {taps.streak.side < 0 && <Ionicons name="play-back" size={18} color={colors.text} />}
          <Text style={styles.skippedText}>{taps.streak.seconds} s</Text>
          {taps.streak.side > 0 && <Ionicons name="play-forward" size={18} color={colors.text} />}
        </View>
      )}
      {panel && <OptionsPanel sections={sections} onClose={() => setPanel(null)} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  checking: { color: colors.textMuted, fontSize: text.small },
  overlay: { backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingTop: space.lg },
  title: { color: colors.text, fontSize: text.title, fontWeight: '600', flex: 1 },
  discMenu: { flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 40 },
  discMenuText: { color: colors.text, fontSize: text.body, fontWeight: '500' },
  middle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 56 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  time: { color: colors.text, fontSize: text.small, fontVariant: ['tabular-nums'], minWidth: 44, textAlign: 'center' },
  notice: { position: 'absolute', alignSelf: 'center', color: colors.danger, fontSize: text.small },
  skip: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 40,
    paddingHorizontal: space.md,
    borderRadius: radius,
    backgroundColor: 'rgba(0,0,0,0.8)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  skipText: { color: colors.text, fontSize: text.body, fontWeight: '500' },
  skipped: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 40,
    paddingHorizontal: space.md,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  skippedText: { color: colors.text, fontSize: text.body, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
