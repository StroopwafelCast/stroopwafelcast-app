import { useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api, ApiError, fetchClient, needsCode, serverUrl, unwrap } from '@/api/client';
import { Button, ErrorText, Field, Muted } from '@/components/ui';
import { useFeature } from '@/lib/features';
import { readReturn, RETURN_ADDRESS } from '@/lib/provider-sign-in';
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
  // The sign-in provider's account that nobody here is linked to: the password sign-in links it.
  const [link, setLink] = useState<{ code: string; secret: string; name: string } | null>(null);
  const hasProvider = useFeature('provider-sign-in');
  const status = $api.useQuery('get', '/api/setup/status', undefined, { enabled: hasProvider });
  const provider = (hasProvider && status.data?.provider) || null;
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  async function signIn() {
    setError(null);
    setBusy(true);
    try {
      const { token } = await unwrap(
        fetchClient.POST('/api/auth/token', {
          body: { username, password, deviceName: Device.modelName ?? null, ...(code ? { code } : {}), ...(link ? { linkCode: link.code, linkSecret: link.secret } : {}) },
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
      // Too late to link: back to the provider's button.
      if (link && e instanceof ApiError && e.status === 409) setLink(null);
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function signInWithProvider(name: string) {
    setError(null);
    setBusy(true);
    try {
      const { url, secret } = await unwrap(fetchClient.POST('/api/auth/provider/app'));
      const result = await WebBrowser.openAuthSessionAsync(serverUrl(url), RETURN_ADDRESS);
      if (result.type !== 'success') return; // closed
      const back = readReturn(result.url, name);
      if (back.kind === 'problem') return setError(back.text);
      if (back.kind === 'not-linked') {
        setCode(null);
        return setLink({ code: back.code, secret, name: back.name || name });
      }
      const { token } = await unwrap(
        fetchClient.POST('/api/auth/provider/token', {
          body: { code: back.code, secret, deviceName: Device.modelName ?? null },
        }),
      );
      queryClient.clear();
      await signedIn(token);
    } catch (e) {
      setError(messageOf(e));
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
            {link && <Text style={styles.link}>Link {link.name} to your account</Text>}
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
            <Button
              title={link ? 'Link and sign in' : 'Sign in'}
              onPress={signIn}
              busy={busy}
              disabled={!username || !password || code === ''}
            />
            {error && <ErrorText>{error}</ErrorText>}
            {link ? (
              <Button
                title="Cancel"
                variant="secondary"
                disabled={busy}
                onPress={() => {
                  setLink(null);
                  setCode(null);
                  setError(null);
                }}
              />
            ) : (
              <>
                {provider && (
                  <Button
                    title={`Sign in with ${provider}`}
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void signInWithProvider(provider)}
                  />
                )}
                <Button title="Other server" variant="secondary" onPress={leaveServer} />
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function messageOf(e: unknown) {
  if (e instanceof ApiError && e.status === 429 && !e.problem) return 'Too many tries. Wait a minute and try again.';
  return e instanceof Error ? e.message : 'Could not sign in.';
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.xl, gap: space.md, alignItems: 'stretch' },
  brand: { color: colors.accent, fontSize: 28, fontWeight: '700', textAlign: 'center', marginTop: space.xl * 2 },
  link: { color: colors.text, fontSize: 16, fontWeight: '600' },
  form: { gap: space.md, marginTop: space.lg },
});
