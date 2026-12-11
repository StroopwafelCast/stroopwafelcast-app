import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, space, text } from '@/theme';

export type Option = { key: string; label: string; detail?: string };
export type Section = { title: string; options: Option[]; selected: string; onSelect: (key: string) => void };

/** A list over the right of the picture (Subtitles, or Audio and Quality); a tap outside it closes it. */
export function OptionsPanel({ sections, onClose }: { sections: Section[]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.panel, { paddingRight: insets.right }]}>
        <ScrollView contentContainerStyle={styles.content}>
          {sections.map((section) => (
            <View key={section.title}>
              <Text style={styles.title}>{section.title}</Text>
              {section.options.map((option) => {
                const selected = option.key === section.selected;
                return (
                  <Pressable
                    key={option.key}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    onPress={() => {
                      section.onSelect(option.key);
                      onClose();
                    }}>
                    <Ionicons name="checkmark" size={18} color={colors.text} style={{ opacity: selected ? 1 : 0 }} />
                    <Text style={styles.label} numberOfLines={1}>
                      {option.label}
                    </Text>
                    {option.detail && <Text style={styles.detail}>{option.detail}</Text>}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', top: 0, right: 0, bottom: 0, width: 300, backgroundColor: 'rgba(23,23,23,0.96)' },
  content: { paddingVertical: space.md },
  title: { color: colors.textMuted, fontSize: text.small, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, height: 40, paddingHorizontal: space.md },
  pressed: { backgroundColor: colors.muted },
  label: { color: colors.text, fontSize: text.body, flex: 1 },
  detail: { color: colors.textMuted, fontSize: text.small },
});
