import { useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, fetchClient, needsCode, unwrap } from '@/api/client';
import { Button, ErrorText, Field, Muted } from '@/components/ui';
import { leaveServer, signedIn, useSession } from '@/lib/session';
import { colors, space } from '@/theme';

export default function SignIn() {
  const { server } = useSession();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The password was right, and the account has two-factor authentication: null until the server asks for a code.
  const [code, setCode] = useState<string | null>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  async function signIn() {
    setError(null);
    setBusy(true);
    try {
      const { token } = await unwrap(
        fetchClient.POST('/api/auth/token', {
          body: { username, password, deviceName: Device.modelName ?? null, ...(code ? { code } : {}) },
        }),
      );
      queryClient.clear();
      await signedIn(token);
    } catch (e) {
      if (needsCode(e) && code === null) {
        setCode('');
        // Asking for the code is no error; too many wrong ones is.
        if (e.status === 401) return;
      }
      setError(
        e instanceof ApiError && e.status === 429 && !e.problem
          ? 'Too many tries. Wait a minute and try again.'
          : e instanceof Error
            ? e.message
            : 'Could not sign in.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.brand}>
            Stroopwafel<Text style={{ color: '#bd6c17' }}>Cast</Text>
          </Text>
          <Muted>{server?.url.replace(/^https?:\/\//, '')}</Muted>
          <View style={styles.form}>
            <Field
              label="Username"
              value={username}
              onChangeText={(text) => {
                setUsername(text);
                setCode(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              submitBehavior="submit"
            />
            <Field
              ref={passwordRef}
              label="Password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                setCode(null);
              }}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={signIn}
            />
            {code !== null && (
              <Field
                label="Code from your authenticator app, or a recovery code"
                value={code}
                onChangeText={setCode}
                autoFocus
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                returnKeyType="go"
                onSubmitEditing={signIn}
              />
            )}
            <Button title="Sign in" onPress={signIn} busy={busy} disabled={!username || !password || code === ''} />
            {error && <ErrorText>{error}</ErrorText>}
            <Button title="Other server" variant="secondary" onPress={leaveServer} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.xl, gap: space.md, alignItems: 'stretch' },
  brand: { color: colors.accent, fontSize: 28, fontWeight: '700', textAlign: 'center', marginTop: space.xl * 2 },
  form: { gap: space.md, marginTop: space.lg },
});
