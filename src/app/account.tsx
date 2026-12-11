import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api, fetchClient } from '@/api/client';
import { BackButton } from '@/components/top-bar';
import { Button, Muted } from '@/components/ui';
import { leaveServer, signedOut, useSession } from '@/lib/session';
import { colors, radius, space, text } from '@/theme';

export default function Account() {
  const { server } = useSession();
  const queryClient = useQueryClient();
  const me = $api.useQuery('get', '/api/auth/me');

  async function signOut() {
    // Ends the token on the server too; signed out here whatever it answers.
    await fetchClient.POST('/api/auth/logout').catch(() => undefined);
    queryClient.clear();
    router.dismissAll();
    await signedOut();
  }

  async function changeServer() {
    queryClient.clear();
    router.dismissAll();
    await leaveServer();
  }

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.head}>
        <BackButton />
      </View>
      <View style={styles.content}>
        <View style={styles.card}>
          <Text style={styles.name}>{me.data?.displayName ?? me.data?.username ?? ''}</Text>
          <Muted>{server?.url.replace(/^https?:\/\//, '')} · {server?.version}</Muted>
        </View>
        <Button
          title="Sign in another device"
          variant="secondary"
          icon={<Ionicons name="qr-code-outline" size={18} color={colors.text} />}
          onPress={() => router.push('/link')}
        />
        <Button title="Sign out" onPress={signOut} />
        <Button title="Change server" variant="secondary" onPress={changeServer} />
        <Muted>StroopwafelCast app {Constants.expoConfig?.version}</Muted>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  head: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  content: { padding: space.lg, gap: space.md },
  card: { backgroundColor: colors.card, borderRadius: radius, padding: space.lg, gap: 2 },
  name: { color: colors.text, fontSize: text.title, fontWeight: '600' },
});
