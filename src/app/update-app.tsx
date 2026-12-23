import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Muted } from '@/components/ui';
import { leaveServer, useSession } from '@/lib/session';
import { colors, space, text } from '@/theme';

/** The server asks for a newer app (its health's minAppVersion). */
export default function UpdateApp() {
  const { server } = useSession();
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        <Ionicons name="arrow-up-circle-outline" size={48} color={colors.textMuted} />
        <Text style={styles.title}>This server needs a newer app.</Text>
        <Muted>{server?.url.replace(/^https?:\/\//, '')} · {server?.version}</Muted>
        <Button title="Change server" variant="secondary" onPress={leaveServer} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  title: { color: colors.text, fontSize: text.title, fontWeight: '600', textAlign: 'center' },
});
