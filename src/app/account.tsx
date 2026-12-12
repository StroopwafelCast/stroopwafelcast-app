import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api, fetchClient, type Me } from '@/api/client';
import { BackButton } from '@/components/top-bar';
import { Button, Muted } from '@/components/ui';
import { downloadsAvailable, mobileDataAllowed, setMobileData } from '@/lib/downloads';
import { useFeature } from '@/lib/features';
import { userImageSource } from '@/lib/images';
import { leaveServer, signedOut, useSession } from '@/lib/session';
import { colors, radius, space, text } from '@/theme';

export default function Account() {
  const { server } = useSession();
  const queryClient = useQueryClient();
  const me = $api.useQuery('get', '/api/auth/me');
  const signInCodes = useFeature('sign-in-codes');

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
          {me.data && <Avatar person={me.data} />}
          <View style={styles.who}>
            <Text style={styles.name}>{me.data?.displayName ?? me.data?.username ?? ''}</Text>
            <Muted>{server?.url.replace(/^https?:\/\//, '')} · {server?.version}</Muted>
          </View>
        </View>
        {signInCodes && (
          <Button
            title="Sign in another device"
            variant="secondary"
            icon={<Ionicons name="qr-code-outline" size={18} color={colors.text} />}
            onPress={() => router.push('/link')}
          />
        )}
        {downloadsAvailable && <MobileData />}
        <Button title="Sign out" onPress={signOut} />
        <Button title="Change server" variant="secondary" onPress={changeServer} />
        <Muted>StroopwafelCast app {Constants.expoConfig?.version}</Muted>
      </View>
    </SafeAreaView>
  );
}

/** Downloads over mobile data, or only on Wi-Fi (the default). */
function MobileData() {
  const [on, setOn] = useState(mobileDataAllowed);
  return (
    <View style={styles.setting}>
      <Text style={styles.settingText}>Download over mobile data</Text>
      <Switch
        value={on}
        onValueChange={(next) => {
          setOn(next);
          setMobileData(next);
        }}
        trackColor={{ true: colors.accent, false: colors.muted }}
        thumbColor={colors.text}
      />
    </View>
  );
}

/** Their picture on a circle, or their initial, as the web's UserAvatar. */
function Avatar({ person }: { person: Me }) {
  const source = userImageSource(person);
  if (source) return <Image source={source} style={styles.avatar} contentFit="cover" transition={0} />;
  return (
    <View style={[styles.avatar, styles.initial]}>
      <Text style={styles.initialText}>{person.displayName.trim().charAt(0).toUpperCase() || '?'}</Text>
    </View>
  );
}

const AVATAR = 44;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  head: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  content: { padding: space.lg, gap: space.md },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius,
    padding: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  who: { flex: 1, gap: 2 },
  setting: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingText: { color: colors.text, fontSize: text.body },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, backgroundColor: colors.muted },
  initial: { alignItems: 'center', justifyContent: 'center' },
  initialText: { color: colors.text, fontSize: text.title, fontWeight: '600' },
  name: { color: colors.text, fontSize: text.title, fontWeight: '600' },
});
