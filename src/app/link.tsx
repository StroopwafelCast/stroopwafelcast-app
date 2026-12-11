import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Linking, PixelRatio, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api, ApiError, fetchClient, unwrap } from '@/api/client';
import { BackButton } from '@/components/top-bar';
import { Button, ErrorText, Field, Loading } from '@/components/ui';
import { hasFeature } from '@/lib/features';
import { useSession } from '@/lib/session';
import { codeFromScan, formatCode, normalizeCode } from '@/lib/sign-in-code';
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
          ) : code ? (
            <CodeDetails key={code} code={code} onOther={() => router.setParams({ code: undefined })} />
          ) : (
            <ChooseCode onCode={(chosen) => router.setParams({ code: chosen })} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ChooseCode({ onCode }: { onCode: (code: string) => void }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);

  function choose() {
    const chosen = normalizeCode(typed);
    if (chosen) onCode(chosen);
    else setError('A code has 6 letters and digits.');
  }

  return (
    <>
      <Scanner onCode={onCode} />
      <Field
        label="Code"
        value={typed}
        onChangeText={(value) => {
          setTyped(value.toUpperCase());
          setError(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="go"
        onSubmitEditing={choose}
        style={styles.codeInput}
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button title="Continue" variant="secondary" onPress={choose} disabled={!typed.trim()} />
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

function CodeDetails({ code, onOther }: { code: string; onOther: () => void }) {
  const me = $api.useQuery('get', '/api/auth/me');
  const info = useQuery({
    queryKey: ['sign-in-code', code],
    queryFn: () => unwrap(fetchClient.GET('/api/auth/codes/{code}', { params: { path: { code } } })),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const answer = useMutation({
    mutationFn: (verb: 'approve' | 'deny') =>
      unwrap(
        verb === 'approve'
          ? fetchClient.POST('/api/auth/codes/{code}/approve', { params: { path: { code } } })
          : fetchClient.POST('/api/auth/codes/{code}/deny', { params: { path: { code } } }),
      ),
  });

  if (info.isPending) return <Loading />;
  if (info.isError)
    return (
      <>
        <ErrorText>{message(info.error)}</ErrorText>
        <Button title="Another code" variant="secondary" onPress={onOther} />
      </>
    );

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

  const device = info.data;
  const name = me.data?.displayName ?? me.data?.username ?? '';
  return (
    <>
      <View style={styles.card}>
        <Row label="Code" value={formatCode(device.code)} mono />
        <Row label="Device" value={device.device ?? 'Unknown'} />
        <Row
          label="Network"
          value={device.sameNetwork ? 'This network' : `Another network · ${device.network}`}
          danger={!device.sameNetwork}
        />
      </View>
      {answer.isError && <ErrorText>{message(answer.error)}</ErrorText>}
      <Button
        title={`Sign in as ${name}`}
        onPress={() => answer.mutate('approve')}
        busy={answer.isPending && answer.variables === 'approve'}
        disabled={answer.isPending || !me.data}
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

function Row({ label, value, mono, danger }: { label: string; value: string; mono?: boolean; danger?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, mono && styles.mono, danger && { color: colors.danger }]}>{value}</Text>
    </View>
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
  card: { backgroundColor: colors.card, borderRadius: radius, padding: space.lg, gap: space.sm },
  row: { flexDirection: 'row', gap: space.md },
  rowLabel: { color: colors.textMuted, fontSize: text.body, width: 72 },
  rowValue: { color: colors.text, fontSize: text.body, flex: 1 },
  mono: { fontFamily: 'monospace', letterSpacing: 2 },
  done: { alignItems: 'center', gap: space.md, paddingVertical: space.xl },
  doneText: { color: colors.text, fontSize: text.title, fontWeight: '600' },
});
