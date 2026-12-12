import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useVideoPlayer, type VideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hit, initialButton } from '@/lib/disc/buttons';
import {
  buttonsFor,
  type ButtonState,
  decodePixels,
  forcedPress,
  highlightAt,
  type MenuCell,
  overlayAt,
  paint,
  selectable,
} from '@/lib/disc/overlay';
import { containRect, fromStorage, toStorage } from '@/lib/disc/picture-rect';
import type { MenuOutput } from '@/lib/disc/vm';
import { palettedPng, pngUri } from '@/lib/png';
import { colors, space, text } from '@/theme';

/** How long a pressed button shows its "activated" colours before the disc moves on. */
const PRESSED_MS = 120;
/** How often the cell's clock is read (highlights and timeouts go by it). */
const TICK_MS = 100;
/** The bar (Back, Main menu) hides after this long without a touch. */
const HIDE_BAR_MS = 3000;

/** Outside the component: the players are native objects, not React state. */
function setLoop(player: VideoPlayer, loop: boolean) {
  player.loop = loop;
}
function playFromStart(player: VideoPlayer) {
  player.currentTime = 0;
  player.play();
}

/** Where a disc's picture, clip or music is read from: the server's (with its headers), or a file on the phone. */
export type AssetSource = (name: string) => { uri: string; headers?: Record<string, string> };

/**
 * A DVD menu cell: its picture (a still, or a clip for a motion menu) and music, with the disc's buttons drawn over it
 * by recolouring its overlay (a paletted PNG of the overlay's rectangle). A tap presses the button under the finger;
 * a tap elsewhere brings up Back and Main menu. When the cell and its still are over, `onEnded`.
 */
export function MenuView({
  asset,
  output,
  cell,
  widescreen,
  remembered,
  onActivate,
  onEnded,
  onBack,
  onRootMenu,
  round,
  loop,
}: {
  asset: AssetSource;
  /** Counts the disc's steps: the same cell shown again (a menu that loops) plays again from its start, in place. */
  round: number;
  /** The cell plays itself again, unchanged, when it ends: its clip loops by itself (no reload, no gap). */
  loop: boolean;
  output: MenuOutput;
  cell: MenuCell;
  widescreen: boolean;
  /** The button the disc highlighted last (SPRM 8). */
  remembered: number;
  onActivate: (button: number, command: string) => void;
  onEnded: () => void;
  onBack: () => void;
  onRootMenu: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isClip = !!cell.picture?.endsWith('.mp4');
  const [clipSource] = useState(() => (isClip && cell.picture ? asset(cell.picture) : null));
  const [musicSource] = useState(() => (cell.audio ? asset(cell.audio) : null));
  const clip = useVideoPlayer(clipSource, (p) => {
    setLoop(p, loop);
    p.play();
  });
  const music = useVideoPlayer(musicSource, (p) => p.play());
  const startedAt = useRef<number | null>(null);
  const clipEnded = useRef<number | null>(null);
  const [time, setTime] = useState(0);
  /** The button picked by hand, for the highlight it was picked in (a new highlight starts over). */
  const [choice, setChoice] = useState<{ start: number; button: number } | null>(null);
  const [pressed, setPressed] = useState(false);
  const [bar, setBar] = useState(true);
  const [touched, setTouched] = useState(0);

  const storage = { width: cell.storageWidth, height: cell.storageHeight };
  const rect = containRect(width, height, cell.width / cell.height);
  const highlight = highlightAt(cell, time);
  const buttons = useMemo(() => buttonsFor(highlight, widescreen), [highlight, widescreen]);
  // The PGC names the overlay stream for each display; the 16:9 one here.
  const stream = output.pgc.subpictures[0]?.wide ?? null;
  const overlay = overlayAt(cell, time, stream);
  const pixels = useMemo(() => (overlay ? decodePixels(overlay.pixels, overlay.width * overlay.height) : null), [overlay]);

  useEffect(() => setLoop(clip, loop), [clip, loop]);

  // The cell's clock: the clip's own time (and on past its end, while it holds), else time since it appeared (a still).
  useEffect(() => {
    startedAt.current ??= Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      setTime(
        isClip
          ? clipEnded.current !== null
            ? clip.duration + (now - clipEnded.current) / 1000
            : clip.currentTime
          : (now - (startedAt.current ?? now)) / 1000,
      );
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [isClip, clip]);

  // The cell ends after its duration (a clip: when it ends), then holds its still: 255 until a button is pressed.
  const endedRef = useRef(onEnded);
  useEffect(() => {
    endedRef.current = onEnded;
  });
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    if (isClip) return; // the clip's end says so
    const timer = setTimeout(() => setPlayed(true), Math.max(0, cell.duration) * 1000);
    return () => clearTimeout(timer);
  }, [cell, round, isClip]);
  useEffect(() => {
    const sub = clip.addListener('playToEnd', () => {
      if (clip.loop) return;
      clipEnded.current = Date.now();
      setPlayed(true);
    });
    return () => sub.remove();
  }, [clip]);

  // The same cell again (the disc looped it, changing something): from its start, in place, without a reload.
  const [seenRound, setSeenRound] = useState(round);
  if (round !== seenRound) {
    setSeenRound(round);
    setPlayed(false);
    setPressed(false);
    setChoice(null); // the disc's highlight (SPRM 8) again
  }
  const firstRound = useRef(round);
  useEffect(() => {
    if (round === firstRound.current) return;
    clipEnded.current = null;
    startedAt.current = Date.now();
    playFromStart(isClip ? clip : music);
  }, [round, isClip, clip, music]);
  useEffect(() => {
    if (!played || output.still === 255) return;
    const timer = setTimeout(() => endedRef.current(), output.still * 1000);
    return () => clearTimeout(timer);
  }, [played, output.still]);

  // The highlight: the button picked in this highlight, else where it starts (forced, remembered or the first).
  const selected =
    choice && highlight && choice.start === highlight.start && buttons.some((b) => b.number === choice.button)
      ? choice.button
      : initialButton(buttons, highlight, remembered);
  const setSelected = useCallback((button: number) => setChoice({ start: highlight?.start ?? 0, button }), [highlight]);

  // Picking ends at the highlight's select end (a menu's timeout); only the disc presses then.
  const canPick = selectable(highlight, time, cell.duration);
  const press = useCallback(
    (number: number, byDisc = false) => {
      const button = buttons.find((b) => b.number === number);
      if (!button || pressed || (!byDisc && !canPick)) return;
      setSelected(number);
      setPressed(true);
      setTimeout(() => onActivate(number, button.command), PRESSED_MS);
    },
    [buttons, pressed, onActivate, setSelected, canPick],
  );

  // The disc presses a button by itself (forced activation) once selecting ends, once per highlight.
  const due = forcedPress(highlight, time, cell.duration);
  const forced = due ? `${highlight?.start}:${due}` : null;
  const pressRef = useRef(press);
  useEffect(() => {
    pressRef.current = press;
  });
  useEffect(() => {
    if (!forced) return;
    const timer = setTimeout(() => pressRef.current(Number(forced.split(':')[1]), true), 0);
    return () => clearTimeout(timer);
  }, [forced]);

  // The overlay with the highlighted button's colours: only its own rectangle, made again when what's lit changes.
  const drawn = useMemo(() => {
    if (!overlay || !pixels || overlay.width <= 0 || overlay.height <= 0) return null;
    const state: ButtonState = selected ? { number: selected, activated: pressed } : null;
    const image = paint(overlay, pixels, output.pgc.palette, highlight, buttons, state);
    return { at: image, uri: pngUri(palettedPng(image.width, image.height, image.indices, image.colours)) };
  }, [overlay, pixels, selected, pressed, highlight, buttons, output.pgc.palette]);

  // The bar comes up with a touch that isn't on a button, and goes after a while.
  useEffect(() => {
    if (!bar) return;
    const timer = setTimeout(() => setBar(false), HIDE_BAR_MS);
    return () => clearTimeout(timer);
  }, [bar, touched]);

  // The system's Back leaves the disc, as the bar's Back does.
  const backRef = useRef(onBack);
  useEffect(() => {
    backRef.current = onBack;
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const place = (r: { x: number; y: number; width: number; height: number }) => ({
    position: 'absolute' as const,
    left: r.x,
    top: r.y,
    width: r.width,
    height: r.height,
  });

  return (
    <Pressable
      style={styles.page}
      testID="disc-menu"
      onPress={(e) => {
        // The page fills the screen: where the finger is on the screen is where it is on the page.
        const point = toStorage(rect, storage, e.nativeEvent.pageX, e.nativeEvent.pageY);
        const number = point ? hit(buttons, point.x, point.y) : 0;
        if (number) press(number);
        else {
          setBar(true);
          setTouched((n) => n + 1);
        }
      }}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {isClip ? (
          <VideoView player={clip} style={place(rect)} nativeControls={false} contentFit="fill" />
        ) : (
          cell.picture && (
            <Image source={asset(cell.picture)} style={place(rect)} contentFit="fill" transition={null} />
          )
        )}
        {drawn && (
          <Image
            source={{ uri: drawn.uri }}
            style={place(fromStorage(rect, storage, drawn.at))}
            contentFit="fill"
            transition={null}
            cachePolicy="none"
          />
        )}
      </View>
      {bar && (
        <View
          style={[
            styles.bar,
            { paddingTop: insets.top + space.lg, paddingLeft: insets.left + space.lg, paddingRight: insets.right + space.lg },
          ]}>
          <Pressable onPress={onBack} hitSlop={10} accessibilityLabel="Back">
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </Pressable>
          <Pressable onPress={onRootMenu} hitSlop={10} style={styles.root}>
            <MaterialIcons name="home" size={22} color={colors.text} />
            <Text style={styles.rootText}>Main menu</Text>
          </Pressable>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: space.xl,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  root: { flexDirection: 'row', alignItems: 'center', gap: space.xs, height: 40 },
  rootText: { color: colors.text, fontSize: text.body, fontWeight: '500' },
});
