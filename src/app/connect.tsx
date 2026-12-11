import * as Network from 'expo-network';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field, Heading, Muted } from '@/components/ui';
import { findTyped, scan } from '@/lib/discovery';
import { type Server, chooseServer, useSession } from '@/lib/session';
import { colors, radius, space, text } from '@/theme';

/** Too old for the app: no POST /api/auth/token (before the phone app's sign-in). */
async function tooOld(server: Server) {
  try {
    const response = await fetch(`${server.url}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-StroopwafelCast-Request': '1' },
      body: '{}',
    });
    return response.status === 404 || response.status === 405;
  } catch {
    return false;
  }
}

export default function Connect() {
  const { servers: saved } = useSession();
  const [address, setAddress] = useState('');
  const [found, setFound] = useState<Server[]>([]);
  const [scanning, setScanning] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scanRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    scanRef.current = controller;
    (async () => {
      const ip = await Network.getIpAddressAsync().catch(() => '');
      await scan(ip, (server) => setFound((list) => (list.some((s) => s.id === server.id) ? list : [...list, server])),
        controller.signal);
      if (!controller.signal.aborted) setScanning(false);
    })();
    return () => controller.abort();
  }, []);

  async function choose(server: Server) {
    setError(null);
    setBusy(true);
    try {
      if (await tooOld(server)) {
        setError(`This server (${server.version}) is too old for the app. Update it first.`);
        return;
      }
      scanRef.current?.abort();
      await chooseServer(server);
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    setError(null);
    setBusy(true);
    try {
      const server = await findTyped(address);
      if (!server) setError('No StroopwafelCast server answers there.');
      else await choose(server);
    } finally {
      setBusy(false);
    }
  }

  // Saved servers first, where the scan found them now if it did (a new address); then the rest found.
  const list: { server: Server; saved: boolean }[] = [
    ...saved.map((s) => ({ server: found.find((f) => f.id === s.id) ?? s, saved: true })),
    ...found.filter((f) => !saved.some((s) => s.id === f.id)).map((server) => ({ server, saved: false })),
  ];

  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.brand}>
            Stroopwafel<Text style={{ color: '#bd6c17' }}>Cast</Text>
          </Text>
          <View style={styles.section}>
            <Heading>On this network</Heading>
            {list.map(({ server, saved }) => (
              <Pressable
                key={server.id}
                onPress={() => choose(server)}
                disabled={busy}
                style={({ pressed }) => [styles.server, pressed && { opacity: 0.7 }]}>
                <Text style={styles.serverName}>{server.url.replace(/^https?:\/\//, '')}</Text>
                <Muted>{saved ? `Saved · ${server.version}` : server.version}</Muted>
              </Pressable>
            ))}
            {scanning ? <Muted>Looking…</Muted> : !list.length && <Muted>None found</Muted>}
          </View>
          <View style={styles.section}>
            <Field
              label="Server address"
              value={address}
              onChangeText={setAddress}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              onSubmitEditing={connect}
            />
            <Button title="Connect" onPress={connect} busy={busy} disabled={!address.trim()} />
            {error && <ErrorText>{error}</ErrorText>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.xl, gap: space.xl },
  brand: { color: colors.accent, fontSize: 28, fontWeight: '700', textAlign: 'center', marginVertical: space.xl },
  section: { gap: space.md },
  server: {
    backgroundColor: colors.card,
    borderRadius: radius,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: 2,
  },
  serverName: { color: colors.text, fontSize: text.body, fontWeight: '600' },
});
