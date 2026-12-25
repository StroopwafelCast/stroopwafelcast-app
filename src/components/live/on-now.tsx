import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Row, THUMB_WIDTH } from '@/components/cards';
import { ChannelLogo } from '@/components/live/channel-logo';
import { watchChannel } from '@/components/live/channel-row';
import { useNow } from '@/components/live/use-live';
import { EdgeProgress } from '@/components/ui';
import { timesOf } from '@/lib/format';
import { programmeSource } from '@/lib/images';
import { type OnNow, programmeProgress } from '@/lib/live';
import { colors, radius, text } from '@/theme';

/** Home's row of what's on now, on the channels with a guide; a card watches the channel. */
export function OnNowRow({ channels }: { channels: OnNow[] }) {
  const now = useNow();
  return (
    <Row
      title="On now"
      data={channels}
      keyOf={(c) => c.id}
      render={(c) => (
        <Pressable
          onPress={() => watchChannel(c.id)}
          accessibilityLabel={`Watch ${c.name}`}
          style={({ pressed }) => [{ width: THUMB_WIDTH }, pressed && { opacity: 0.7 }]}>
          <View style={styles.picture}>
            {c.now.hasImage ? (
              // Guides send stills and posters alike: whole, as on the web.
              <Image source={programmeSource(c.now.id, THUMB_WIDTH)} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} />
            ) : (
              <ChannelLogo channel={c} width={72} />
            )}
            <EdgeProgress value={programmeProgress(c.now, now)} />
          </View>
          <Text style={styles.title} numberOfLines={1}>
            {c.now.title}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {c.name} · {timesOf(c.now)}
          </Text>
        </Pressable>
      )}
      action={{ label: 'All', onPress: () => router.navigate('/live') }}
    />
  );
}

const styles = StyleSheet.create({
  picture: {
    height: (THUMB_WIDTH * 9) / 16,
    borderRadius: radius,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  title: { color: colors.text, fontSize: text.body, marginTop: 4 },
  sub: { color: colors.textMuted, fontSize: text.small },
});
