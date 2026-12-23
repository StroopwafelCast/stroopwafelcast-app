import * as Network from 'expo-network';
import { useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ServerIcon } from '@/components/server-icon';
import { Button, ErrorText, Field, Heading, Muted } from '@/components/ui';
import { findTyped, scan, serverTooOld } from '@/lib/discovery';
import { type Server, chooseServer, serverName, tooOldMessage, useSession } from '@/lib/session';
import { colors, radius, space, text } from '@/theme';

export default function Connect() {
  const { servers: saved, notice } = useSession();
  const [address, setAddress] = useState('');
  const [found, setFound] = useState<Server[]>([]);
  const [scanning, setScanning] = useState(true);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scanRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    scanRef.current = controller;
    (async () => {
      const ip = await Network.getIpAddressAsync().catch(() => '');
      const seen = new Set<string>();
      await scan(ip, (server) => {
        // A server can answer at two addresses: the first counts. It replaces what an earlier scan knew.
        if (seen.has(server.id)) return;
        seen.add(server.id);
        setFound((list) =>
          list.some((s) => s.id === server.id) ? list.map((s) => (s.id === server.id ? server : s)) : [...list, server]);
      }, controller.signal);
      if (!controller.signal.aborted) setScanning(false);
    })();
    return () => controller.abort();
  }, [round]);

  function scanAgain() {
    setScanning(true);
    setRound((n) => n + 1);
  }

  // Scan again when the app becomes active. On the first start, iOS asks for access to the local network. It refuses
  // every request before the answer, so that scan finds nothing. The app is inactive while iOS asks.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && scanAgain());
    return () => sub.remove();
  }, []);

  async function choose(server: Server) {
    setError(null);
    setBusy(true);
    try {
      // A saved server not seen by the scan keeps what it had: chooseServer's refresh tells.
      if (serverTooOld(server)) {
        setError(tooOldMessage(server));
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

  // A saved server can be anywhere, so it has its own section, with the address where the scan found it now if it did.
  const savedNow = saved.map((s) => found.find((f) => f.id === s.id) ?? s);
  const others = found.filter((f) => !saved.some((s) => s.id === f.id));

  const row = (server: Server) => (
    <Pressable
      key={server.id}
      onPress={() => choose(server)}
      disabled={busy}
      style={({ pressed }) => [styles.server, pressed && { opacity: 0.7 }]}>
      <ServerIcon server={server} />
      <View style={styles.serverText}>
        <Text style={styles.serverName} numberOfLines={1}>
          {serverName(server)}
        </Text>
        <Muted>
          {server.url.replace(/^https?:\/\//, '')} · {server.version}
        </Muted>
      </View>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.brand}>
            Stroopwafel<Text style={{ color: '#bd6c17' }}>Cast</Text>
          </Text>
          {savedNow.length > 0 && (
            <View style={styles.section}>
              <Heading>Saved</Heading>
              {savedNow.map(row)}
            </View>
          )}
          <View style={styles.section}>
            <Heading>On this network</Heading>
            {others.map(row)}
            {scanning ? <Muted>Looking…</Muted> : !others.length && <Muted>{found.length ? 'No others' : 'None found'}</Muted>}
            {!scanning && <Button title="Scan again" variant="secondary" onPress={scanAgain} />}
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
            {(error ?? notice) && <ErrorText>{error ?? notice}</ErrorText>}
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  serverText: { flex: 1, gap: 2 },
  serverName: { color: colors.text, fontSize: text.body, fontWeight: '600' },
});
