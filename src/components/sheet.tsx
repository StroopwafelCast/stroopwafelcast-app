import { Ionicons } from '@expo/vector-icons';
import { type ReactNode, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, useAnimatedValue, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, space, text } from '@/theme';

/** How long the sheet slides and the backdrop fades, in ms. */
const SLIDE = 150;

/**
 * A sheet from the bottom. `close` slides it away and then calls `onClose`. The modal's own slide would move the backdrop
 * along with the sheet. `locked`: a tap beside it doesn't close it.
 */
export function Sheet({
  locked,
  onClose,
  children,
}: {
  locked?: boolean;
  onClose: () => void;
  children: (close: () => Promise<void>) => ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [height, setHeight] = useState(windowHeight);
  const shown = useAnimatedValue(0);
  const closing = useRef<Promise<void> | null>(null);

  const slide = (toValue: 0 | 1) =>
    new Promise<void>((resolve) =>
      Animated.timing(shown, { toValue, duration: SLIDE, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => resolve()),
    );
  const close = () => (closing.current ??= slide(0).then(onClose));
  const dismiss = () => {
    if (!locked) void close();
  };

  return (
    <Modal transparent animationType="none" onShow={() => void slide(1)} onRequestClose={dismiss} statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[styles.scrim, { opacity: shown }]}>
        <Pressable style={styles.fill} onPress={dismiss} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={[
          styles.sheet,
          { paddingBottom: space.lg + insets.bottom },
          { transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] },
        ]}>
        {children(close)}
      </Animated.View>
    </Modal>
  );
}

/** Something to do, in a sheet. */
export function SheetAction({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={20} color={colors.textMuted} />
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Behind the sheet as well, so that its rounded corners show the backdrop.
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  fill: { flex: 1 },
  sheet: {
    marginTop: 'auto',
    backgroundColor: colors.card,
    borderTopLeftRadius: radius * 2,
    borderTopRightRadius: radius * 2,
    padding: space.lg,
    gap: space.md,
  },
  action: { height: 44, flexDirection: 'row', alignItems: 'center', gap: space.md },
  label: { flex: 1, color: colors.text, fontSize: text.body },
});
