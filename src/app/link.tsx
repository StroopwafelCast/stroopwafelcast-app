import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Linking, PixelRatio, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api, ApiError, fetchClient, type Schemas, unwrap } from '@/api/client';
import { BackButton } from '@/components/top-bar';
import { Button, ErrorText, Field, Loading } from '@/components/ui';
import { hasFeature, useFeature } from '@/lib/features';
import { useSession } from '@/lib/session';
import { CODE_LENGTH, codeFromScan, deviceIcon, formatCode, normalizeCode, typeCode } from '@/lib/sign-in-code';
import { colors, radius, space, text } from '@/theme';

const message = (e: unknown) =>
  e instanceof ApiError && e.status === 429 && !e.problem
    ? 'Too many wrong codes. Wait a few minutes and try again.'
    : e instanceof Error
      ? e.message
      : "That didn't work.";

/**
 * Signing another device in (a TV, a computer) with its code, as the web's /link (the server's
 * docs/sign-in-with-a-code.md): its QR scanned here or its code typed, then the device that asked and its network,
 * and Sign in as … or Deny. Also opened by stroopwafelcast://link?code=….
 */
export default function Link() {
  const params = useLocalSearchParams<{ code?: string }>();
  const code = normalizeCode(params.code ?? '');
  const { server } = useSession();

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.head}>
        <BackButton />
        <Text style={styles.title}>Sign in another device</Text>
      </View>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {server?.features === undefined ? (
            // Not read yet (stored by an earlier app): the refresh when the app started is on its way.
            <Loading />
          ) : !hasFeature(server, 'sign-in-codes') ? (
            <ErrorText>This server can&apos;t sign in other devices.</ErrorText>
          ) : (
            <SignIn key={code} initialCode={code} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The code, scanned or typed, then its device. The last character looks it up; a wrong code stays, to correct. */
function SignIn({ initialCode }: { initialCode: string | null }) {
  const [typed, setTyped] = useState(formatCode(initialCode ?? ''));
  const [tooShort, setTooShort] = useState(false);
  // A whole code from a QR or a link shows the field only when it turns out wrong.
  const [scanned, setScanned] = useState(!!initialCode);
  // The camera makes room for the keyboard, which would cover the error and Next.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => setTyping(true)),
      Keyboard.addListener('keyboardDidHide', () => setTyping(false)),
    ];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  const code = normalizeCode(typed);
  const whole = typed.replace('-', '').length === CODE_LENGTH;
  const info = useQuery({
    queryKey: ['sign-in-code', code],
    queryFn: () => unwrap(fetchClient.GET('/api/auth/codes/{code}', { params: { path: { code: code! } } })),
    enabled: !!code,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });

  if (code && info.data) return <CodeDetails code={code} device={info.data} />;
  if (code && scanned && info.isPending) return <Loading />;

  const error =
    code && info.isError
      ? message(info.error)
      : whole && !code
        ? "That code isn't valid or has expired."
        : tooShort
          ? 'A code has 6 letters and digits.'
          : null;
  const next = () => {
    if (!code) setTooShort(true);
    else if (!info.isFetching) {
      setScanned(false);
      void info.refetch();
    }
  };
  return (
    <>
      {!typing && (
        <Scanner
          onCode={(chosen) => {
            setScanned(true);
            setTyped(formatCode(chosen));
          }}
        />
      )}
      <Field
        label="Code"
        value={typed}
        onChangeText={(value) => {
          setScanned(false);
          setTooShort(false);
          setTyped(typeCode(value, typed));
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="go"
        submitBehavior="submit"
        onSubmitEditing={next}
        style={styles.codeInput}
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button title="Next" variant="secondary" onPress={next} busy={!!code && info.isFetching} disabled={!typed} />
    </>
  );
}

/** The camera, reading QR codes until one holds a sign-in code; it asks for the camera the first time. */
function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [wrong, setWrong] = useState(false);

  useEffect(() => {
    if (permission?.status === 'undetermined') requestPermission();
  }, [permission?.status, requestPermission]);

  if (!permission?.granted)
    return (
      <View style={[styles.frame, styles.blocked]}>
        <Ionicons name="qr-code-outline" size={48} color={colors.textMuted} />
        {permission && permission.status !== 'undetermined' && (
          <Button
            title="Allow the camera"
            variant="secondary"
            onPress={permission.canAskAgain ? requestPermission : () => Linking.openSettings()}
          />
        )}
      </View>
    );

  return (
    <>
      <View style={styles.frame}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            const code = codeFromScan(data);
            if (code) onCode(code);
            else setWrong(true);
          }}
        />
        <Viewfinder />
      </View>
      {wrong && <ErrorText>That QR code isn&apos;t a sign-in code.</ErrorText>}
    </>
  );
}

/** Where to aim: a square in the middle of the camera's picture, its corners marked and the rest dimmed. */
function Viewfinder() {
  // The dimmed part is one border, in whole pixels: strips side by side would leave hairline seams.
  const [size, setSize] = useState(0);
  const m = PixelRatio.roundToNearestPixel(size * AIM_MARGIN);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={(e) => setSize(e.nativeEvent.layout.width)}>
      {size > 0 && (
        <>
          <View style={[StyleSheet.absoluteFill, styles.dim, { borderWidth: m }]} />
          <View style={[styles.corner, { top: m, left: m }, styles.topLeft]} />
          <View style={[styles.corner, { top: m, right: m }, styles.topRight]} />
          <View style={[styles.corner, { bottom: m, left: m }, styles.bottomLeft]} />
          <View style={[styles.corner, { bottom: m, right: m }, styles.bottomRight]} />
        </>
      )}
    </View>
  );
}

/** The space around the square to aim at, as a share of the camera's square picture. */
const AIM_MARGIN = 0.18;
const CORNER = 28;
const CORNER_LINE = 4;

/** How long Sign in as … waits, so a tap meant for what was there before can't approve a device. */
const APPROVE_AFTER_MS = 1000;

function CodeDetails({ code, device }: { code: string; device: Schemas['SignInCodeInfo'] }) {
  const me = $api.useQuery('get', '/api/auth/me');
  // An older server doesn't tell the kind and the address.
  const detailed = useFeature('device-notices');
  const answer = useMutation({
    mutationFn: (verb: 'approve' | 'deny') =>
      unwrap(
        verb === 'approve'
          ? fetchClient.POST('/api/auth/codes/{code}/approve', { params: { path: { code } } })
          : fetchClient.POST('/api/auth/codes/{code}/deny', { params: { path: { code } } }),
      ),
  });

  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), APPROVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  if (answer.isSuccess)
    return (
      <View style={styles.done}>
        <Ionicons
          name={answer.variables === 'approve' ? 'checkmark-circle' : 'close-circle'}
          size={48}
          color={answer.variables === 'approve' ? colors.text : colors.textMuted}
        />
        <Text style={styles.doneText}>{answer.variables === 'approve' ? 'Signed in.' : 'Denied.'}</Text>
        <Button title="Done" variant="secondary" onPress={() => router.back()} />
      </View>
    );

  const name = me.data?.displayName ?? me.data?.username ?? '';
  return (
    <>
      <View style={styles.card}>
        <View style={styles.picture}>
          <Ionicons name={deviceIcon(detailed ? device.kind : undefined)} size={36} color={colors.text} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.device}>{device.device ?? 'Unknown device'}</Text>
          {detailed && device.address && <Text style={styles.detail}>{device.address}</Text>}
          <Text style={[styles.detail, !device.sameNetwork && { color: colors.danger }]}>
            {device.sameNetwork ? 'This network' : 'Another network'}
          </Text>
        </View>
      </View>
      {answer.isError && <ErrorText>{message(answer.error)}</ErrorText>}
      <Button
        title={`Sign in as ${name}`}
        onPress={() => answer.mutate('approve')}
        busy={answer.isPending && answer.variables === 'approve'}
        disabled={!ready || answer.isPending || !me.data}
      />
      <Button
        title="Deny"
        variant="secondary"
        onPress={() => answer.mutate('deny')}
        busy={answer.isPending && answer.variables === 'deny'}
        disabled={answer.isPending}
      />
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
  title: { color: colors.text, fontSize: text.title, fontWeight: '600' },
  content: { padding: space.lg, gap: space.md },
  frame: { aspectRatio: 1, borderRadius: radius, overflow: 'hidden', backgroundColor: colors.card },
  blocked: { alignItems: 'center', justifyContent: 'center', gap: space.lg },
  dim: { borderColor: 'rgba(0,0,0,0.45)' },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.text },
  topLeft: { borderTopWidth: CORNER_LINE, borderLeftWidth: CORNER_LINE, borderTopLeftRadius: radius },
  topRight: { borderTopWidth: CORNER_LINE, borderRightWidth: CORNER_LINE, borderTopRightRadius: radius },
  bottomLeft: { borderBottomWidth: CORNER_LINE, borderLeftWidth: CORNER_LINE, borderBottomLeftRadius: radius },
  bottomRight: { borderBottomWidth: CORNER_LINE, borderRightWidth: CORNER_LINE, borderBottomRightRadius: radius },
  codeInput: { fontFamily: 'monospace', letterSpacing: 4 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius, padding: space.lg, gap: space.lg },
  picture: { width: 72, height: 72, borderRadius: radius, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  device: { color: colors.text, fontSize: text.title, fontWeight: '600' },
  detail: { color: colors.textMuted, fontSize: text.body },
  done: { alignItems: 'center', gap: space.md, paddingVertical: space.xl },
  doneText: { color: colors.text, fontSize: text.title, fontWeight: '600' },
});
