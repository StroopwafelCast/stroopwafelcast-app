import { Ionicons } from '@expo/vector-icons';
import { Image, type ImageSource } from 'expo-image';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ImageRef, ItemSummary } from '@/api/client';
import { EdgeProgress } from '@/components/ui';
import { episodeLabel } from '@/lib/format';
import { imageSource } from '@/lib/images';
import { colors, radius, space, text } from '@/theme';

export const POSTER_WIDTH = 112;
export const THUMB_WIDTH = 220;

export function openItem(item: { id: string }) {
  router.push(`/items/${item.id}`);
}

function Picture({
  image,
  source,
  width,
  ratio,
  label,
  children,
}: {
  image?: ImageRef | null;
  /** A picture that isn't one of the server's images, shown over it. */
  source?: ImageSource;
  width: number;
  ratio: number;
  label: string;
  children?: ReactNode;
}) {
  return (
    <View style={[styles.picture, { width, height: width / ratio }]}>
      {image ? (
        <Image source={imageSource(image, width)} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />
      ) : (
        <Text style={styles.placeholder} numberOfLines={3}>
          {label}
        </Text>
      )}
      {source && <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} />}
      {children}
    </View>
  );
}

/** The corner mark: watched, or how many episodes are left. */
function Badge({ item }: { item: ItemSummary }) {
  if (item.played)
    return (
      <View style={styles.badge}>
        <Ionicons name="checkmark" size={12} color={colors.primaryText} />
      </View>
    );
  if ((item.kind === 'Series' || item.kind === 'Season') && item.unplayedCount)
    return (
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{item.unplayedCount}</Text>
      </View>
    );
  return null;
}

/** A poster (2:3) with its title and year, as in a library's grid. */
export function PosterCard({ item, width = POSTER_WIDTH }: { item: ItemSummary; width?: number }) {
  return (
    <Pressable onPress={() => openItem(item)} style={({ pressed }) => [{ width }, pressed && styles.pressed]}>
      <View>
        <Picture image={item.primary} width={width} ratio={2 / 3} label={item.title}>
          <EdgeProgress value={item.progress} />
        </Picture>
        <Badge item={item} />
      </View>
      <Text style={styles.title} numberOfLines={1}>
        {item.title}
      </Text>
      {item.year != null && <Text style={styles.sub}>{item.year}</Text>}
    </Pressable>
  );
}

/** A 16:9 picture with the item's name under it: Continue watching, Next up, episodes. */
export function ThumbCard({
  item,
  thumb,
  width = THUMB_WIDTH,
  onPress,
}: {
  item: ItemSummary;
  thumb?: ImageRef | null;
  width?: number;
  onPress?: () => void;
}) {
  const episode = episodeLabel(item);
  return (
    <Pressable
      onPress={onPress ?? (() => openItem(item))}
      style={({ pressed }) => [{ width }, pressed && styles.pressed]}>
      <View>
        <Picture image={thumb ?? item.primary} width={width} ratio={16 / 9} label={item.title}>
          <EdgeProgress value={item.progress} />
        </Picture>
      </View>
      <Text style={styles.title} numberOfLines={1}>
        {item.seriesTitle ?? item.title}
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {item.seriesTitle ? [episode, item.title].filter(Boolean).join(' · ') : item.year}
      </Text>
    </Pressable>
  );
}

/** A titled row that scrolls sideways. */
/** A card for something that isn't an item of its own (a disc's extras): a picture, a title and a line under it. */
export function TitleCard({
  title,
  sub,
  image,
  source,
  width = THUMB_WIDTH,
  onPress,
}: {
  title: string;
  sub?: string;
  image?: ImageRef | null;
  source?: ImageSource;
  width?: number;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ width }, pressed && styles.pressed]} accessibilityLabel={`Play ${title}`}>
      <Picture image={image} source={source} width={width} ratio={16 / 9} label={title} />
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      {!!sub && (
        <Text style={styles.sub} numberOfLines={1}>
          {sub}
        </Text>
      )}
    </Pressable>
  );
}

export function Row<T>({
  title,
  data,
  keyOf,
  render,
  action,
}: {
  title: string;
  data: T[];
  keyOf: (item: T) => string;
  render: (item: T) => ReactNode;
  action?: { label: string; onPress: () => void };
}) {
  if (!data.length) return null;
  return (
    <View style={styles.row}>
      <View style={styles.rowHead}>
        <Text style={styles.rowTitle}>{title}</Text>
        {action && (
          <Pressable onPress={action.onPress} hitSlop={8}>
            <Text style={styles.rowAction}>{action.label}</Text>
          </Pressable>
        )}
      </View>
      <FlatList
        horizontal
        data={data}
        keyExtractor={keyOf}
        renderItem={({ item }) => <>{render(item)}</>}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rowList}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  picture: {
    borderRadius: radius,
    backgroundColor: colors.card,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: { color: colors.textMuted, fontSize: text.small, textAlign: 'center', padding: space.sm },
  pressed: { opacity: 0.7 },
  title: { color: colors.text, fontSize: text.body, marginTop: space.xs },
  sub: { color: colors.textMuted, fontSize: text.small },
  badge: {
    position: 'absolute',
    top: space.xs,
    right: space.xs,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.primaryText, fontSize: 11, fontWeight: '700' },
  row: { gap: space.sm },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
  },
  rowTitle: { color: colors.text, fontSize: text.title, fontWeight: '600' },
  rowAction: { color: colors.textMuted, fontSize: text.small },
  rowList: { paddingHorizontal: space.lg, gap: space.md },
});
