import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, space, text } from '@/theme';

/** A tab's title with the account button. */
export function TopBar({ title }: { title: string }) {
  return (
    <View style={styles.bar}>
      <Text style={styles.title}>{title}</Text>
      <Pressable onPress={() => router.push('/account')} hitSlop={10} accessibilityLabel="Account">
        <Ionicons name="person-circle-outline" size={28} color={colors.text} />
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
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  title: { color: colors.text, fontSize: text.heading, fontWeight: '700' },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
