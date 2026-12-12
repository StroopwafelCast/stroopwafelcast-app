import { router } from 'expo-router';
import { type ReactNode, type Ref, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

import { downloadsAvailable } from '@/lib/downloads';
import { checkReachable, useServerReachable } from '@/lib/reachable';
import { colors, controlHeight, radius, space, text } from '@/theme';

export function Heading({ children }: { children: ReactNode }) {
  return <Text style={styles.heading}>{children}</Text>;
}

export function Muted({ children, lines }: { children: ReactNode; lines?: number }) {
  return (
    <Text style={styles.muted} numberOfLines={lines}>
      {children}
    </Text>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <Text style={styles.error}>{children}</Text>;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  busy = false,
  disabled = false,
  icon,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  busy?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : styles.secondary,
        (pressed || disabled) && styles.dimmed,
      ]}>
      {busy ? (
        <ActivityIndicator color={primary ? colors.primaryText : colors.text} />
      ) : (
        <>
          {icon}
          <Text style={[styles.buttonText, primary && styles.primaryText]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label: string; ref?: Ref<React.ComponentRef<typeof TextInput>> }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.accent}
        style={[styles.input, style]}
        {...props}
      />
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.textMuted} />
    </View>
  );
}

/** Offline mode: the server doesn't answer, the downloads still play. */
export function Offline() {
  const [busy, setBusy] = useState(false);
  const retry = () => {
    setBusy(true);
    void checkReachable().finally(() => setBusy(false));
  };
  return (
    <View style={[styles.center, { gap: space.md }]}>
      <Text style={styles.heading}>Can’t reach the server</Text>
      {downloadsAvailable && <Text style={styles.body}>Your downloads still play.</Text>}
      <View style={styles.actions}>
        {downloadsAvailable && <Button title="Downloads" onPress={() => router.navigate('/downloads')} />}
        <Button title="Try again" variant="secondary" busy={busy} onPress={retry} />
      </View>
    </View>
  );
}

/** A page that couldn't load: why, or offline mode when the server doesn't answer. */
export function Failed({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const reachable = useServerReachable();
  if (!reachable) return <Offline />;
  return (
    <View style={[styles.center, { gap: space.md }]}>
      <ErrorText>{error instanceof Error ? error.message : 'Something went wrong.'}</ErrorText>
      {onRetry && <Button title="Try again" variant="secondary" onPress={onRetry} />}
    </View>
  );
}

/** A thin bar for how far something has been watched (0..1). */
export function ProgressBar({ value }: { value: number }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${Math.min(1, Math.max(0, value)) * 100}%` }]} />
    </View>
  );
}

/** How far something has been watched, along a picture's bottom edge (inside its rounded, clipped box), as on the web. */
export function EdgeProgress({ value }: { value: number | null | undefined }) {
  if (!value || value <= 0 || value >= 1) return null;
  return (
    <View style={styles.edge}>
      <View style={[styles.edgeFill, { width: `${value * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { color: colors.text, fontSize: text.title, fontWeight: '600' },
  muted: { color: colors.textMuted, fontSize: text.small },
  body: { color: colors.textMuted, fontSize: text.body, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: space.sm },
  error: { color: colors.danger, fontSize: text.body, textAlign: 'center' },
  button: {
    height: controlHeight,
    borderRadius: radius,
    paddingHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.muted },
  dimmed: { opacity: 0.6 },
  buttonText: { color: colors.text, fontSize: text.body, fontWeight: '600' },
  primaryText: { color: colors.primaryText },
  field: { gap: space.xs },
  label: { color: colors.textMuted, fontSize: text.small },
  input: {
    height: controlHeight + 4,
    borderRadius: radius,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    color: colors.text,
    fontSize: text.body,
    paddingHorizontal: space.md,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  track: { height: 3, backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 2, overflow: 'hidden' },
  fill: { height: 3, backgroundColor: colors.primary },
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(0,0,0,0.5)' },
  edgeFill: { height: 4, backgroundColor: colors.primary },
});
