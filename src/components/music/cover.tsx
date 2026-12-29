import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import type { ImageRef } from '@/api/client';
import { imageSource } from '@/lib/images';
import { colors, radius } from '@/theme';

/** An album's cover, or an artist's picture on a circle; an icon without one. */
export function Cover({ image, size, round }: { image?: ImageRef | null; size: number; round?: boolean }) {
  return (
    <View style={[styles.box, { width: size, height: size, borderRadius: round ? size / 2 : size < 80 ? 4 : radius }]}>
      {image ? (
        <Image source={imageSource(image, size)} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
      ) : (
        <Ionicons name={round ? 'person' : 'musical-note'} size={size * 0.4} color={colors.textMuted} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
