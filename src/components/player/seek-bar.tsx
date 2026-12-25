import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { clock } from '@/lib/format';
import type { Thumbnail } from '@/lib/trickplay';
import { colors, text } from '@/theme';

/** The thumbnail's width in points (the web's on a touch screen). */
const THUMB_WIDTH = 160;

/** Seek previews: the thumbnail for a moment (a path on the server), and a source for a sheet's path. */
export type Preview = {
  at: (seconds: number) => Thumbnail | null;
  source: (path: string) => { uri: string; headers?: Record<string, string> };
  /** Sheets ready to show (prefetched): a thumbnail shows only then, never a blank box. */
  loaded: ReadonlySet<string>;
};

/**
 * The film's whole length, whatever part of it the stream holds; dragging shows the time, letting go seeks. While
 * dragging (`tip`), the moment's thumbnail and time show over the bar.
 */
export function SeekBar({
  duration,
  position,
  chapters,
  onScrub,
  onSeek,
  tip,
  preview,
  label = clock,
}: {
  duration: number;
  position: number;
  chapters: number[];
  onScrub: (time: number) => void;
  onSeek: (time: number) => void;
  /** The drag's moment, shown over the bar. */
  tip: number | null;
  preview?: Preview;
  /** The drag's moment as text (a live channel: how far behind live). */
  label?: (time: number) => string;
}) {
  const bar = useRef<React.ComponentRef<typeof View>>(null);
  const box = useRef({ left: 0, width: 1 });
  const [width, setWidth] = useState(0);
  const at = (pageX: number) => Math.min(1, Math.max(0, (pageX - box.current.left) / box.current.width)) * duration;
  const fraction = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <View
      ref={bar}
      style={styles.seek}
      hitSlop={{ top: 16, left: 8, right: 8 }} // not below: there is the home bar
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
        bar.current?.measureInWindow((left: number, _top: number, w: number) => (box.current = { left, width: w || 1 }));
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => onScrub(at(e.nativeEvent.pageX))}
      onResponderMove={(e) => onScrub(at(e.nativeEvent.pageX))}
      onResponderRelease={(e) => onSeek(at(e.nativeEvent.pageX))}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${fraction * 100}%` }]} />
        {chapters
          .filter((c) => c > 0 && c < duration)
          .map((c) => (
            <View key={c} style={[styles.chapter, { left: `${(c / duration) * 100}%` }]} />
          ))}
      </View>
      <View style={[styles.knob, { left: `${fraction * 100}%` }]} />
      {tip != null && width > 0 && <Tip time={tip} label={label(tip)} duration={duration} width={width} preview={preview} />}
    </View>
  );
}

/** The moment over the bar, kept inside it at its ends. */
function Tip({
  time,
  label,
  duration,
  width,
  preview,
}: {
  time: number;
  label: string;
  duration: number;
  width: number;
  preview?: Preview;
}) {
  const thumb = preview?.at(time) ?? null;
  const picture = thumb && preview?.loaded.has(thumb.path) ? thumb : null;
  const boxWidth = picture ? THUMB_WIDTH : 56;
  const center = duration > 0 ? (Math.min(time, duration) / duration) * width : 0;
  const left = Math.min(Math.max(center - boxWidth / 2, 0), Math.max(0, width - boxWidth));
  return (
    <View style={[styles.tip, { left, width: boxWidth }]} pointerEvents="none">
      {picture && preview && <Picture thumb={picture} source={preview.source(picture.path)} />}
      <Text style={styles.tipText}>{label}</Text>
    </View>
  );
}

/** One thumbnail out of its sheet: the sheet scaled and moved behind a window the thumbnail's size. */
function Picture({ thumb, source }: { thumb: Thumbnail; source: { uri: string; headers?: Record<string, string> } }) {
  const scale = THUMB_WIDTH / thumb.width;
  return (
    <View style={{ width: THUMB_WIDTH, height: thumb.height * scale, overflow: 'hidden' }} testID="seek-preview">
      <Image
        key={thumb.path} // another sheet may have another size, and an image shows its old one until the new one is there
        source={source}
        cachePolicy="memory-disk"
        transition={0}
        style={{
          position: 'absolute',
          left: -thumb.x * scale,
          top: -thumb.y * scale,
          width: thumb.sheetWidth * scale,
          height: thumb.sheetHeight * scale,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  seek: { flex: 1, height: 32, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  chapter: { position: 'absolute', top: 0, width: 2, height: 4, backgroundColor: 'rgba(0,0,0,0.6)' },
  knob: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, backgroundColor: colors.text },
  tip: {
    position: 'absolute',
    bottom: 32,
    alignItems: 'center',
    overflow: 'hidden',
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.85)',
  },
  tipText: { color: colors.text, fontSize: text.small, fontVariant: ['tabular-nums'], paddingVertical: 2 },
});
