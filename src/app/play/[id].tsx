import { Ionicons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, type VideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { $api, fetchClient, type PlaybackInfo, serverHeaders, serverUrl } from '@/api/client';
import { Button, ErrorText, Loading } from '@/components/ui';
import { clock, episodeLabel, secondsToTicks } from '@/lib/format';
import { plannedMethods } from '@/lib/plan';
import { isConverted, type Method, needsKeyframe, streamPath } from '@/lib/stream';
import { colors, space, text } from '@/theme';
import { mediaCapabilities } from '../../../modules/media-caps';

/** Without data this long, the next method is tried. */
const STALL_MS = 15_000;
const PROGRESS_EVERY_MS = 10_000;
const HIDE_CONTROLS_MS = 4_000;

/** Outside the component: the player is the native object, not React state. */
function setTime(player: VideoPlayer, seconds: number) {
  player.currentTime = seconds;
}

const newSession = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default function PlayRoute() {
  const { id, t } = useLocalSearchParams<{ id: string; t?: string }>();
  const info = $api.useQuery('get', '/api/items/{id}/playback', { params: { path: { id } } }, { staleTime: 0 });

  useKeepAwake();
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    };
  }, []);

  return (
    <View style={styles.page}>
      <StatusBar hidden />
      {info.isPending ? (
        <Loading />
      ) : info.isError ? (
        <Failure message={(info.error as unknown) instanceof Error ? (info.error as unknown as Error).message : 'This can’t be played.'} />
      ) : (
        <Player info={info.data} start={Number(t ?? 0) || 0} />
      )}
    </View>
  );
}

function Failure({ message }: { message: string }) {
  return (
    <View style={styles.center}>
      <ErrorText>{message}</ErrorText>
      <Button title="Back" variant="secondary" onPress={() => router.back()} />
    </View>
  );
}

function Player({ info, start }: { info: PlaybackInfo; start: number }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [plan] = useState(() => plannedMethods(info, mediaCapabilities()));
  const methods = plan.methods;
  const [session] = useState(newSession);
  const [attempt, setAttempt] = useState({ index: 0, start });
  const method: Method | undefined = methods[attempt.index];
  // Film time = offset + the player's time: converted streams start at 0 where they were asked to start.
  const offset = method && isConverted(method) ? attempt.start : 0;
  const [failed, setFailed] = useState<string | null>(null);
  const [controls, setControls] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null);

  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.5;
  });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const time = useEvent(player, 'timeUpdate', {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const position = offset + (time?.currentTime ?? 0);
  const positionRef = useRef(position);
  // Whether this attempt's stream has played (reached readyToPlay).
  const started = useRef(false);
  useEffect(() => {
    started.current = false;
  }, [attempt]);
  useEffect(() => {
    positionRef.current = position;
  }, [position]);

  // Load the stream for this attempt.
  useEffect(() => {
    if (!method) return;
    const box = {
      width: PixelRatio.getPixelSizeForLayoutSize(Math.max(width, height)),
      height: PixelRatio.getPixelSizeForLayoutSize(Math.min(width, height)),
    };
    const path = streamPath(info.fileId, method, {
      start: attempt.start,
      session,
      audio: method === 'direct' ? undefined : (info.audio.find((a) => a.isDefault) ?? info.audio[0])?.index,
      box,
    });
    let cancelled = false;
    player
      .replaceAsync({
        uri: serverUrl(path),
        headers: serverHeaders(),
        contentType: 'progressive',
        metadata: { title: info.title },
      })
      .then(() => {
        if (cancelled) return;
        if (method === 'direct' && attempt.start > 0) setTime(player, attempt.start);
        player.play();
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, method]);

  // A failure or a stall moves on to the next method, from where it got to.
  const next = useCallback(
    (reason: string) => {
      setAttempt((a) => {
        if (a.index + 1 >= methods.length) {
          setFailed(reason);
          return a;
        }
        return { index: a.index + 1, start: positionRef.current };
      });
    },
    [methods.length],
  );
  useEffect(() => {
    if (status === 'error') next(error?.message ?? 'This can’t be played on this phone.');
  }, [status, error, next]);
  // Only before a stream first plays: buffering later isn't a reason to give it up.
  useEffect(() => {
    if (status === 'readyToPlay') started.current = true;
    if (started.current) return;
    const timer = setTimeout(() => next('The stream didn’t start.'), STALL_MS);
    return () => clearTimeout(timer);
  }, [status, attempt, next]);

  // Progress: every 10 s while playing, on pause, and on leaving.
  const report = useCallback(
    (ended = false) => {
      if (positionRef.current < 1 && !ended) return;
      fetchClient
        .POST('/api/playback/progress', {
          body: { itemId: info.itemId, positionTicks: secondsToTicks(positionRef.current), ended },
        })
        .catch(() => undefined);
    },
    [info.itemId],
  );
  useEffect(() => {
    if (!isPlaying) {
      report();
      return;
    }
    const timer = setInterval(() => report(), PROGRESS_EVERY_MS);
    return () => clearInterval(timer);
  }, [isPlaying, report]);
  useEffect(() => () => report(), [report]);
  useEffect(() => {
    // The player also says it ended while it swaps its empty first source for the stream: only the end of a stream
    // that played, near the end of the film, is the end.
    const sub = player.addListener('playToEnd', () => {
      if (!started.current || positionRef.current < Math.min(info.duration * 0.9, info.duration - 30)) return;
      report(true);
      router.back();
    });
    return () => sub.remove();
  }, [player, report, info.duration]);

  // The controls hide after a while of playing.
  useEffect(() => {
    if (!controls || !isPlaying || scrub != null) return;
    const timer = setTimeout(() => setControls(false), HIDE_CONTROLS_MS);
    return () => clearTimeout(timer);
  }, [controls, isPlaying, scrub, position]);

  async function seek(target: number) {
    const to = Math.min(Math.max(0, target), Math.max(0, info.duration - 1));
    if (!method) return;
    if (!isConverted(method)) {
      setTime(player, to);
      return;
    }
    let from = to;
    if (needsKeyframe(method)) {
      const { data } = await fetchClient.GET('/api/files/{id}/keyframe', {
        params: { path: { id: info.fileId }, query: { t: to } },
      });
      if (data) from = data.time;
    }
    setAttempt((a) => ({ index: a.index, start: from }));
  }

  if (failed || !method) return <Failure message={failed ?? plan.reason ?? 'This can’t be played in the app.'} />;

  const shown = scrub ?? position;
  const title = info.seriesTitle
    ? `${info.seriesTitle} · ${[episodeLabel(info), info.title].filter(Boolean).join(' ')}`
    : info.title;

  return (
    <Pressable style={styles.page} onPress={() => setControls((c) => !c)}>
      <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="contain" />
      {status !== 'readyToPlay' && (
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
          <Loading />
        </View>
      )}
      {controls && (
        <View style={[StyleSheet.absoluteFill, styles.overlay]}>
          <View style={[styles.top, { paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg }]}>
            <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={26} color={colors.text} />
            </Pressable>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <View style={styles.middle}>
            <Pressable onPress={() => seek(position - 10)} hitSlop={12} accessibilityLabel="Back 10 seconds">
              <Ionicons name="play-back" size={30} color={colors.text} />
            </Pressable>
            <Pressable
              onPress={() => (isPlaying ? player.pause() : player.play())}
              hitSlop={12}
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
              <Ionicons name={isPlaying ? 'pause' : 'play'} size={48} color={colors.text} />
            </Pressable>
            <Pressable onPress={() => seek(position + 30)} hitSlop={12} accessibilityLabel="Forward 30 seconds">
              <Ionicons name="play-forward" size={30} color={colors.text} />
            </Pressable>
          </View>
          <View style={[styles.bottom, { paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg }]}>
            <Text style={styles.time}>{clock(shown)}</Text>
            <SeekBar
              duration={info.duration}
              position={shown}
              chapters={info.chapters.map((c) => c.start)}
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
    </Pressable>
  );
}

/** The film's whole length, whatever part of it the stream holds; dragging shows the time, letting go seeks. */
function SeekBar({
  duration,
  position,
  chapters,
  onScrub,
  onSeek,
}: {
  duration: number;
  position: number;
  chapters: number[];
  onScrub: (time: number) => void;
  onSeek: (time: number) => void;
}) {
  const bar = useRef<React.ComponentRef<typeof View>>(null);
  const box = useRef({ left: 0, width: 1 });
  const at = (pageX: number) => Math.min(1, Math.max(0, (pageX - box.current.left) / box.current.width)) * duration;
  const fraction = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <View
      ref={bar}
      style={styles.seek}
      onLayout={() => bar.current?.measureInWindow((left: number, _top: number, width: number) => (box.current = { left, width: width || 1 }))}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => onScrub(at(e.nativeEvent.pageX))}
      onResponderMove={(e) => onScrub(at(e.nativeEvent.pageX))}
      onResponderRelease={(e) => onSeek(at(e.nativeEvent.pageX))}>
      <View style={styles.seekTrack}>
        <View style={[styles.seekFill, { width: `${fraction * 100}%` }]} />
        {chapters
          .filter((c) => c > 0 && c < duration)
          .map((c) => (
            <View key={c} style={[styles.chapter, { left: `${(c / duration) * 100}%` }]} />
          ))}
      </View>
      <View style={[styles.knob, { left: `${fraction * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  overlay: { backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.lg },
  title: { color: colors.text, fontSize: text.title, fontWeight: '600', flex: 1 },
  middle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 56 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.lg },
  time: { color: colors.text, fontSize: text.small, fontVariant: ['tabular-nums'], minWidth: 44, textAlign: 'center' },
  seek: { flex: 1, height: 32, justifyContent: 'center' },
  seekTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  seekFill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  chapter: { position: 'absolute', top: 0, width: 2, height: 4, backgroundColor: 'rgba(0,0,0,0.6)' },
  knob: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, backgroundColor: colors.text },
});
