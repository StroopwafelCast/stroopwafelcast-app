import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { LiveChannel } from '@/api/client';
import { ChannelLogo } from '@/components/live/channel-logo';
import { ProgressBar } from '@/components/ui';
import { programmeProgress } from '@/lib/live';
import { colors, space, text } from '@/theme';

const HEIGHT = 60;

/** The channels over the right of the picture, from the one that plays; a tap outside closes them. */
export function ChannelPanel({
  channels,
  current,
  now,
  onPick,
  onClose,
}: {
  channels: LiveChannel[];
  current: string;
  now: number;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const at = channels.findIndex((c) => c.id === current);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.panel, { paddingRight: insets.right }]}>
        <FlatList
          data={channels}
          keyExtractor={(c) => c.id}
          getItemLayout={(_, index) => ({ length: HEIGHT, offset: HEIGHT * index, index })}
          initialScrollIndex={at > 1 ? at - 1 : undefined}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onPick(item.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: item.id === current }}
              style={({ pressed }) => [styles.row, (pressed || item.id === current) && { backgroundColor: colors.muted }]}>
              <ChannelLogo channel={item} width={44} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.number ? `${item.number}  ` : ''}
                  {item.name}
                </Text>
                {item.now && (
                  <>
                    <Text style={styles.now} numberOfLines={1}>
                      {item.now.title}
                    </Text>
                    <ProgressBar value={programmeProgress(item.now, now)} />
                  </>
                )}
              </View>
            </Pressable>
          )}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', top: 0, right: 0, bottom: 0, width: 320, backgroundColor: 'rgba(23,23,23,0.96)' },
  row: { height: HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md },
  name: { color: colors.text, fontSize: text.body },
  now: { color: colors.textMuted, fontSize: text.small },
});
