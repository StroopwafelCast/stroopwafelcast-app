import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { LiveChannel } from '@/api/client';
import { ChannelLogo } from '@/components/live/channel-logo';
import { ProgressBar } from '@/components/ui';
import { timeOf } from '@/lib/format';
import { programmeProgress } from '@/lib/live';
import { colors, space, text } from '@/theme';

export const ROW_HEIGHT = 76;

/** Opens the live player; `group` is the filter the channel was picked in: the player goes through that. */
export function watchChannel(id: string, group?: string) {
  router.push({ pathname: '/live/[id]', params: { id, ...(group ? { group } : {}) } });
}

/** A channel in the list: what's on now and next; a tap watches it. */
export const ChannelRow = memo(function ChannelRow({
  channel,
  group,
  now,
  onFavorite,
}: {
  channel: LiveChannel;
  group?: string;
  now: number;
  onFavorite: (channel: LiveChannel) => void;
}) {
  return (
    <Pressable
      onPress={() => watchChannel(channel.id, group)}
      accessibilityLabel={`Watch ${channel.name}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <ChannelLogo channel={channel} />
      <View style={styles.middle}>
        <Text style={styles.name} numberOfLines={1}>
          {channel.number ? `${channel.number}  ` : ''}
          {channel.name}
        </Text>
        {channel.now && (
          <>
            <Text style={styles.now} numberOfLines={1}>
              {channel.now.title}
            </Text>
            <ProgressBar value={programmeProgress(channel.now, now)} />
          </>
        )}
        {channel.next && (
          <Text style={styles.next} numberOfLines={1}>
            {timeOf(channel.next.start)} {channel.next.title}
          </Text>
        )}
      </View>
      {channel.hasGuide && (
        <Pressable
          onPress={() => router.push(`/channels/${channel.id}`)}
          hitSlop={6}
          style={styles.button}
          accessibilityLabel={`Guide of ${channel.name}`}>
          <Ionicons name="calendar-outline" size={20} color={colors.textMuted} />
        </Pressable>
      )}
      <FavoriteButton channel={channel} onPress={onFavorite} />
    </Pressable>
  );
});

export function FavoriteButton({
  channel,
  onPress,
  color = colors.textMuted,
  size = 20,
}: {
  channel: LiveChannel;
  onPress: (channel: LiveChannel) => void;
  color?: string;
  size?: number;
}) {
  return (
    <Pressable
      onPress={() => onPress(channel)}
      hitSlop={6}
      style={styles.button}
      accessibilityRole="switch"
      accessibilityState={{ checked: channel.favorite }}
      accessibilityLabel="Favourite">
      <Ionicons name={channel.favorite ? 'heart' : 'heart-outline'} size={size} color={channel.favorite ? colors.accent : color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: space.lg, paddingRight: space.md },
  middle: { flex: 1, gap: 2 },
  name: { color: colors.textMuted, fontSize: text.small, fontWeight: '600' },
  now: { color: colors.text, fontSize: text.body },
  next: { color: colors.textMuted, fontSize: text.small },
  button: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
});
