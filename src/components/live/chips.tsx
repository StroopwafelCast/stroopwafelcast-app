import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { colors, space, text } from '@/theme';

/** One choice out of a row that scrolls sideways: a group of channels, a day. */
export function Chips({
  options,
  selected,
  onSelect,
}: {
  options: { key: string; label: string }[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={styles.content}>
      {options.map((o) => {
        const on = o.key === selected;
        return (
          <Pressable
            key={o.key}
            onPress={() => onSelect(o.key)}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[styles.chip, on && styles.on]}>
            <Text style={[styles.label, on && styles.onLabel]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bar: { flexGrow: 0, flexShrink: 0 },
  content: { paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.sm },
  chip: { height: 32, borderRadius: 16, paddingHorizontal: space.md, justifyContent: 'center', backgroundColor: colors.muted },
  on: { backgroundColor: colors.primary },
  label: { color: colors.text, fontSize: text.small, fontWeight: '500' },
  onLabel: { color: colors.primaryText },
});
