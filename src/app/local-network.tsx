import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui';
import { closeLocalNetworkIntro } from '@/lib/session';
import { colors, space, text } from '@/theme';

/**
 * The first screen on an iPhone: why iOS asks for the local network. Continue opens the connect screen, and its scan
 * makes iOS ask. Apple's rules for a screen before a permission: one button, which does not say "Allow", and no way
 * around the question.
 */
export default function LocalNetwork() {
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        <Ionicons name="wifi" size={56} color={colors.accent} />
        <Text style={styles.title}>Connect to your server</Text>
        <Text style={styles.body}>
          Your iPhone will ask if StroopwafelCast can use your local network. Without this access, the app can’t find or
          connect to a server at home.
        </Text>
      </View>
      <View style={styles.footer}>
        <Button title="Continue" onPress={closeLocalNetworkIntro} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  title: { color: colors.text, fontSize: text.title, fontWeight: '600', textAlign: 'center' },
  body: { color: colors.textMuted, fontSize: text.body, textAlign: 'center' },
  footer: { padding: space.xl },
});
