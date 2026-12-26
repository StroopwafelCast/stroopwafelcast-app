import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { router } from 'expo-router';
import { type SubtitleTrack, useVideoPlayer, type VideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { $api, type LiveChannel } from '@/api/client';
import { ChannelLogo } from '@/components/live/channel-logo';
import { ChannelPanel } from '@/components/live/channel-panel';
import { FavoriteButton } from '@/components/live/channel-row';
import { useFavorite } from '@/components/live/use-live';
import { useLiveCues } from '@/components/live/use-live-cues';
import { useLiveStream } from '@/components/live/use-live-stream';
import { useLiveWindow } from '@/components/live/use-live-window';
import { controlStyles, HIDE_CONTROLS_MS, HOME_BAR } from '@/components/player/controls';
import { OptionsPanel } from '@/components/player/options-panel';
import { SeekBar } from '@/components/player/seek-bar';
import { Skipped } from '@/components/player/skipped';
import { SubtitleOverlay } from '@/components/player/subtitle-overlay';
import { useActivity } from '@/components/player/use-activity';
import { useTapSeek } from '@/components/player/use-tap-seek';
import { Button, ErrorText } from '@/components/ui';
import { useFeature } from '@/lib/features';
import { timesOf } from '@/lib/format';
import { behindLabel, inWindow, neighbour } from '@/lib/live';
import { store, stored } from '@/lib/preferences';
import { colors, radius, space, text as sizes } from '@/theme';

/**
 * Away from the app this long, the channel opens in a new player: after minutes in the background, Android's player says
 * it plays but its picture stands still. After 3 minutes the server has let the stream go as well.
 */
const AWAY_MS = 30_000;
/** A relayed channel with less than this to rewind only plays live. */
const REWIND_MIN_MS = 60_000;
/** How far behind the newest picture a channel starts: kept between these, whatever the first moments say. */
const LAG_MS = { min: 6_000, max: 20_000 };
/** This much further back than where it started is behind live. */
const BEHIND_MS = 5_000;

const newViewer = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Outside the component: the player is the native object, not React state. */
function setSubtitleTrack(player: VideoPlayer, track: SubtitleTrack | null) {
  player.subtitleTrack = track;
}

/** What Administration → Activity shows, while the channel plays. */
function Activity(props: { player: string; channelId: string; paused: boolean }) {
  useActivity(props);
  return null;
}

/** A live channel, full screen; another channel is another player (its `key`). */
export function LivePlayer({
  id,
  channels,
  onChannel,
  from,
  onAgain,
}: {
  id: string;
  /** The channels to go through: those of the group it was opened from. */
  channels: LiveChannel[];
  onChannel: (id: string) => void;
  /** Where the player before this one was, by the server's clock: it goes on from there if the stream still has it. */
  from?: number;
  /** The same channel in a new player. */
  onAgain: (from?: number) => void;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const favorite = useFavorite();
  const [viewer] = useState(newViewer);
  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.25;
  });
  const { info, source, failed } = useLiveStream(player, id, viewer);
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const channel = channels.find((c) => c.id === id) ?? info?.channel;

  const [controls, setControls] = useState(true);
  const [panel, setPanel] = useState<'channels' | 'subtitles' | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  /** Bumped by every press on the controls: the time until they hide starts again. */
  const [touched, setTouched] = useState(0);
  const shown = controls || !!failed;
  useEffect(() => {
    if (!controls || !isPlaying || scrub != null || panel) return;
    const timer = setTimeout(() => setControls(false), HIDE_CONTROLS_MS);
    return () => clearTimeout(timer);
  }, [controls, isPlaying, scrub, panel, touched]);

  // ---- Where it plays, by the server's clock ------------------------------------------------------------------------

  const windowAt = useLiveWindow(source, controls);
  const [now, setNow] = useState(Date.now);
  const [at, setAt] = useState<{ source: string; time: number } | null>(null);
  /** The same time, for the player after this one. */
  const place = useRef(from);
  useEffect(() => {
    if (!source) return;
    const sub = player.addListener('timeUpdate', ({ currentLiveTimestamp }) => {
      setNow(Date.now());
      if (currentLiveTimestamp == null) return;
      setAt({ source, time: currentLiveTimestamp });
      place.current = currentLiveTimestamp;
    });
    return () => sub.remove();
  }, [player, source]);
  // Paused, the window moves on by itself.
  useEffect(() => {
    if (!controls || isPlaying) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [controls, isPlaying]);

  const window = windowAt(now);
  const time = at && at.source === source ? at.time : null;
  // How far behind the newest picture this channel plays when it's live: as far as it started.
  const [lag, setLag] = useState<{ source: string; ms: number } | null>(null);
  if (source && window && time != null && lag?.source !== source)
    setLag({ source, ms: Math.min(LAG_MS.max, Math.max(LAG_MS.min, window.end - time)) });
  const live = window && lag ? window.end - lag.ms : null;
  const rewind =
    window && live != null && time != null && live > window.start && (info?.converted || window.end - window.start >= REWIND_MIN_MS)
      ? { window, live, time }
      : null;
  const behind = rewind && rewind.live - rewind.time > BEHIND_MS ? rewind.live - rewind.time : 0;
  /** The seek bar's length: from the start of the window to live, in seconds. */
  const length = rewind ? (rewind.live - rewind.window.start) / 1000 : 0;
  const position = rewind ? Math.min(length, Math.max(0, (rewind.time - rewind.window.start) / 1000)) : 0;

  /** To a moment on the server's clock. The iPhone counts the player's own time otherwise than Android: so by a step. */
  function seekTo(target: number) {
    setTouched((n) => n + 1);
    const current = player.currentLiveTimestamp;
    if (!rewind || !source || current == null) return;
    const to = inWindow(target, rewind.window, rewind.live);
    player.seekBy((to - current) / 1000);
    setAt({ source, time: to });
    place.current = to;
  }
  const seek = (seconds: number) => rewind && seekTo(rewind.window.start + seconds * 1000);
  const back = useRef(from);
  useEffect(() => {
    const to = back.current;
    if (to == null || live == null) return;
    back.current = undefined;
    if (rewind && to > rewind.window.start) seekTo(to);
  });

  // ---- Play and pause -----------------------------------------------------------------------------------------------

  /** Whether the viewer wants it playing (not paused). */
  const wanted = useRef(true);
  /** Away for long while paused: play starts it again. */
  const stale = useRef(false);
  function play() {
    wanted.current = true;
    if (stale.current) return onAgain(place.current);
    // Paused for longer than the window: from its oldest moment.
    if (rewind && rewind.time < rewind.window.start) seekTo(rewind.window.start);
    player.play();
  }
  function pause() {
    wanted.current = false;
    player.pause();
  }
  function goLive() {
    if (rewind) seekTo(rewind.live);
    play();
  }

  // The players pause when the app goes to the background, and stay paused when it comes back.
  const away = useRef<number | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') away.current ??= Date.now();
      if (state !== 'active' || away.current == null) return;
      const long = Date.now() - away.current > AWAY_MS;
      away.current = null;
      if (long && !wanted.current) stale.current = true;
      else if (failed || long) onAgain(place.current);
      else if (wanted.current) player.play();
    });
    return () => sub.remove();
  }, [player, failed, onAgain]);

  // ---- Subtitles ----------------------------------------------------------------------------------------------------

  const [subtitles, setSubtitles] = useState(() => stored('liveSubtitles', 'off') === 'on');
  // The app draws those of a channel the server converts (from teletext)…
  const converted = !!info?.converted;
  const own = useLiveCues(converted ? source : null, subtitles, time);
  // …once the first ones came by: teletext often comes without subtitles.
  const tells = useFeature('live-subtitles');
  const told = tells && !!info?.subtitles;
  const signal = $api.useQuery(
    'get',
    '/api/livetv/channels/{id}/signal',
    { params: { path: { id } } },
    { enabled: tells && !told && !!own.track, staleTime: 0, refetchInterval: (q) => (q.state.data?.subtitles ? false : 10_000) },
  );
  const ownTrack = told || (tells && signal.data?.subtitles) ? own.track : null;
  // …and the phone's player those that a channel brings itself.
  const { availableSubtitleTracks: tracks } = useEvent(player, 'availableSubtitleTracksChange', {
    availableSubtitleTracks: player.availableSubtitleTracks,
  });
  const [picked, setPicked] = useState<string | null>(null);
  const texts = converted
    ? ownTrack
      ? [ownTrack]
      : []
    : tracks.map((t) => ({ key: t.id ?? t.label, label: t.label }));
  const text = subtitles ? (texts.find((t) => t.key === picked) ?? texts[0] ?? null) : null;
  const native = converted ? null : (tracks.find((t) => (t.id ?? t.label) === text?.key) ?? null);
  useEffect(() => {
    if (source) setSubtitleTrack(player, native);
  }, [player, source, native]);

  // ---- Taps ---------------------------------------------------------------------------------------------------------

  const toggle = () => setControls((c) => !c);
  const taps = useTapSeek({
    width,
    duration: length,
    position: () => position,
    immediate: () => true,
    toggle,
    onStep: () => setTouched((n) => n + 1),
    seek,
  });

  const zap = (step: number) => {
    const next = neighbour(channels, id, step);
    if (next) onChannel(next.id);
  };
  const others = channels.some((c) => c.id !== id);
  const edge = Math.max(insets.bottom, HOME_BAR);
  const sides = { paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg };
  const tuning = !source && !failed;
  // A channel the server converts gets its first seconds to rewind soon: the buttons keep their place meanwhile.
  const rewinds = !!rewind || info?.converted !== false;

  return (
    <Pressable style={styles.page} onPress={rewind ? taps.onPress : toggle}>
      {/* Never gets touches: see the film player. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="contain" />
      </View>
      {source && <Activity player={viewer} channelId={id} paused={!isPlaying} />}
      {!shown && (tuning || status === 'loading') && (
        <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      )}
      {shown && (
        <View style={[StyleSheet.absoluteFill, controlStyles.overlay]}>
          <View style={[controlStyles.top, sides]}>
            <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={26} color={colors.text} />
            </Pressable>
            {channel && <ChannelLogo channel={channel} width={44} />}
            <View style={{ flex: 1 }}>
              <Text style={styles.title} numberOfLines={1}>
                {channel?.now?.title ?? channel?.name}
              </Text>
              {channel?.now && (
                <Text style={styles.sub} numberOfLines={1}>
                  {channel.name} · {timesOf(channel.now)}
                </Text>
              )}
            </View>
            {texts.length > 0 && !failed && (
              <Pressable onPress={() => setPanel('subtitles')} hitSlop={10} accessibilityLabel="Subtitles">
                <MaterialIcons name={text ? 'closed-caption' : 'closed-caption-off'} size={26} color={colors.text} />
              </Pressable>
            )}
            {channel && <FavoriteButton channel={channel} onPress={favorite} color={colors.text} size={24} />}
            {others && (
              <Pressable onPress={() => setPanel('channels')} hitSlop={10} accessibilityLabel="Channels">
                <Ionicons name="list" size={26} color={colors.text} />
              </Pressable>
            )}
          </View>
          <View style={controlStyles.middle}>
            {others && (
              <Pressable onPress={() => zap(-1)} hitSlop={12} accessibilityLabel="Previous channel">
                <Ionicons name="play-skip-back" size={26} color={colors.text} />
              </Pressable>
            )}
            {failed ? (
              <View style={styles.failure}>
                <ErrorText>{failed}</ErrorText>
                <Button title="Try again" variant="secondary" onPress={() => onAgain()} />
              </View>
            ) : (
              <>
                {rewinds && (
                  <Pressable
                    onPress={() => seek(position - 10)}
                    disabled={!rewind}
                    hitSlop={12}
                    style={!rewind && styles.off}
                    accessibilityLabel="Back 10 seconds">
                    <Ionicons name="play-back" size={30} color={colors.text} />
                  </Pressable>
                )}
                {tuning || (status === 'loading' && !isPlaying) ? (
                  <ActivityIndicator size="large" color={colors.text} style={styles.play} />
                ) : (
                  <Pressable
                    onPress={() => {
                      setTouched((n) => n + 1);
                      if (isPlaying) pause();
                      else play();
                    }}
                    hitSlop={12}
                    style={styles.play}
                    accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
                    <Ionicons name={isPlaying ? 'pause' : 'play'} size={48} color={colors.text} />
                  </Pressable>
                )}
                {rewinds && (
                  <Pressable
                    onPress={() => seek(position + 10)}
                    disabled={!behind}
                    hitSlop={12}
                    style={!behind && styles.off}
                    accessibilityLabel="Forward 10 seconds">
                    <Ionicons name="play-forward" size={30} color={colors.text} />
                  </Pressable>
                )}
              </>
            )}
            {others && (
              <Pressable onPress={() => zap(1)} hitSlop={12} accessibilityLabel="Next channel">
                <Ionicons name="play-skip-forward" size={26} color={colors.text} />
              </Pressable>
            )}
          </View>
          <View style={[controlStyles.bottom, styles.bottom, sides, { paddingBottom: edge + space.lg }]}>
            {rewind && (
              <>
                <Text style={controlStyles.time}>{behind ? behindLabel(behind) : ''}</Text>
                <SeekBar
                  duration={length}
                  position={scrub ?? (behind ? position : length)}
                  chapters={[]}
                  tip={scrub}
                  label={(t) => (length - t < 2 ? 'Live' : behindLabel((length - t) * 1000))}
                  onScrub={setScrub}
                  onSeek={(to) => {
                    setScrub(null);
                    seek(to);
                  }}
                />
              </>
            )}
            {!failed && !tuning && (
              <Pressable
                onPress={goLive}
                disabled={!behind && isPlaying}
                hitSlop={10}
                style={styles.live}
                accessibilityLabel={behind ? 'Go live' : 'Live'}>
                <View style={[styles.dot, { backgroundColor: behind || !isPlaying ? colors.textMuted : '#ef4444' }]} />
                <Text style={styles.liveText}>Live</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
      {text && converted && time != null && (
        <SubtitleOverlay cues={own.cues} time={time / 1000} bottom={shown ? edge + 72 : 20} />
      )}
      <Skipped streak={taps.streak} />
      {panel === 'channels' && (
        <ChannelPanel
          channels={channels}
          current={id}
          now={now}
          onPick={(next) => (next === id ? setPanel(null) : onChannel(next))}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'subtitles' && (
        <OptionsPanel
          sections={[
            {
              title: 'Subtitles',
              options: [{ key: 'off', label: 'Off' }, ...texts],
              selected: text?.key ?? 'off',
              onSelect: (key) => {
                store('liveSubtitles', key === 'off' ? 'off' : 'on');
                setSubtitles(key !== 'off');
                setPicked(key === 'off' ? null : key);
              },
            },
          ]}
          onClose={() => setPanel(null)}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: sizes.title, fontWeight: '600' },
  sub: { color: colors.textMuted, fontSize: sizes.small },
  play: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.3 },
  failure: { alignItems: 'center', gap: space.md, maxWidth: 360 },
  // As high with the seek bar as without, so the middle stays where it is.
  bottom: { minHeight: 32, justifyContent: 'flex-end' },
  live: { flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 32, paddingHorizontal: space.sm, borderRadius: radius },
  dot: { width: 8, height: 8, borderRadius: 4 },
  liveText: { color: colors.text, fontSize: sizes.small, fontWeight: '600' },
});
