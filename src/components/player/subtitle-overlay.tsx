import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { activeCues, type Cue, type CueColour, cueParts } from '@/lib/subtitles';

/** The speakers' colours, as light as the web's: teletext's own are hard to read over a picture. */
const CUE_COLOURS: Record<CueColour, string> = {
  yellow: '#fde047',
  lime: '#4ade80',
  cyan: '#67e8f9',
  red: '#f87171',
  magenta: '#e879f9',
  blue: '#60a5fa',
};

/** The cues at `time` (film time), `bottom` from the edge of the screen (higher while the controls show). */
export function SubtitleOverlay({ cues, time, bottom }: { cues: Cue[]; time: number; bottom: number }) {
  const { height } = useWindowDimensions();
  const showing = activeCues(cues, time);
  if (!showing.length) return null;
  const size = Math.round(Math.min(30, Math.max(16, height * 0.055)));
  return (
    <View pointerEvents="none" style={[styles.box, { bottom }]}>
      {showing.map((cue) => (
        <Text key={`${cue.start}-${cue.text}`} style={[styles.cue, { fontSize: size, lineHeight: size * 1.25 }]}>
          {cueParts(cue.text).map((part, i) => (
            <Text
              key={i}
              style={{
                fontStyle: part.i ? 'italic' : 'normal',
                fontWeight: part.b ? '700' : '500',
                textDecorationLine: part.u ? 'underline' : 'none',
                ...(part.colour && { color: CUE_COLOURS[part.colour] }),
              }}>
              {part.text}
            </Text>
          ))}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', left: 48, right: 48, alignItems: 'center' },
  cue: {
    color: '#fff',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.95)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
