import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import type { LiveChannel } from '@/api/client';
import { imageSource } from '@/lib/images';
import { initials } from '@/lib/live';
import { colors, text } from '@/theme';

/** A channel's logo, whole, on a tile of its own size; its initials without one. */
export function ChannelLogo({ channel, width = 52 }: { channel: Pick<LiveChannel, 'name' | 'logo'>; width?: number }) {
  return (
    <View style={[styles.tile, { width, height: Math.round(width * 0.7) }]}>
      {channel.logo ? (
        <Image source={imageSource(channel.logo, width)} style={styles.logo} contentFit="contain" transition={0} />
      ) : (
        <Text style={styles.initials}>{initials(channel.name)}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logo: { position: 'absolute', left: 3, right: 3, top: 3, bottom: 3 },
  initials: { color: colors.textMuted, fontSize: text.small, fontWeight: '600' },
});
