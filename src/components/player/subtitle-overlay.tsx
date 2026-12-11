import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { activeCues, type Cue, cueParts } from '@/lib/subtitles';

/** The cues at `time` (film time), at the bottom of the picture; higher while the controls show. */
export function SubtitleOverlay({ cues, time, lifted }: { cues: Cue[]; time: number; lifted: boolean }) {
  const { height } = useWindowDimensions();
  const showing = activeCues(cues, time);
  if (!showing.length) return null;
  const size = Math.round(Math.min(30, Math.max(16, height * 0.055)));
  return (
    <View pointerEvents="none" style={[styles.box, { bottom: lifted ? 72 : 20 }]}>
      {showing.map((cue) => (
        <Text key={`${cue.start}-${cue.text}`} style={[styles.cue, { fontSize: size, lineHeight: size * 1.25 }]}>
          {cueParts(cue.text).map((part, i) => (
            <Text
              key={i}
              style={{
                fontStyle: part.i ? 'italic' : 'normal',
                fontWeight: part.b ? '700' : '500',
                textDecorationLine: part.u ? 'underline' : 'none',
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
