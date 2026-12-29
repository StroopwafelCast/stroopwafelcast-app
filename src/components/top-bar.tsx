import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openSidebar } from '@/components/sidebar';
import { colors, controlHeight, space, text } from '@/theme';

/** The title of a page in the sidebar, with the menu and search buttons. */
export function TopBar({ title }: { title: string }) {
  return (
    <View style={styles.bar}>
      <Pressable onPress={openSidebar} hitSlop={4} style={styles.button} accessibilityRole="button" accessibilityLabel="Menu">
        <Ionicons name="menu" size={26} color={colors.text} />
      </Pressable>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Pressable
        onPress={() => router.push('/search')}
        hitSlop={4}
        style={styles.button}
        accessibilityRole="button"
        accessibilityLabel="Search">
        <Ionicons name="search" size={22} color={colors.text} />
      </Pressable>
    </View>
  );
}

/** A back button over a page. */
export function BackButton() {
  return (
    <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back} accessibilityLabel="Back">
      <Ionicons name="chevron-back" size={22} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.sm },
  button: { width: controlHeight, height: controlHeight, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.text, fontSize: text.heading, fontWeight: '700' },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
