import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { checkServer, serverTooOld } from './discovery';
import { forgetPreferences } from './preferences';

/** A server the app has used: found again by its id when its address changes (lib/discovery.ts). */
export type Server = {
  id: string;
  url: string;
  version: string;
  /**
   * What it can do, from its health (lib/features.ts): null when it doesn't say (too old for the app), missing when
   * not read yet (stored by an earlier app).
   */
  features?: string[] | null;
  /** The oldest app version it works with, or null for any. */
  minAppVersion?: string | null;
  /** The name its administrator gave it, or null; missing on servers before 0.9.15. */
  name?: string | null;
  /** The version of its own icon, or null. */
  icon?: string | null;
};

/** What the server list calls a server. */
export const serverName = (server: Server) => server.name ?? 'StroopwafelCast';

/** Its own icon, which needs no sign-in, or null for StroopwafelCast's. */
export const serverIconUrl = (server: Server) =>
  server.icon ? `${server.url.replace(/\/$/, '')}/api/branding/icon?v=${server.icon}` : null;

type State = {
  /** False until the stored servers and token have been read. */
  loaded: boolean;
  servers: Server[];
  server: Server | null;
  token: string | null;
  /** Why the app went back to the server list on its own (the server became too old), for the connect screen. */
  notice: string | null;
  /** Whether to say why iOS asks for the local network, before the connect screen's scan makes it ask. */
  localNetworkIntro: boolean;
};

// SecureStore keys: letters, digits, ".", "-" and "_".
const SERVERS = 'stroopwafelcast.servers';
const CURRENT = 'stroopwafelcast.server';
const tokenKey = (serverId: string) => `stroopwafelcast.token.${serverId}`;

let state: State = { loaded: false, servers: [], server: null, token: null, notice: null, localNetworkIntro: false };
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

/** The session now, outside React (the API client). */
export function session(): State {
  return state;
}

export function useSession(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/**
 * An iPhone keeps SecureStore (the Keychain) when the app is deleted, so a new install would still be signed in. The
 * app's documents do go, so when this file is not there, the install is new and everything from before is removed. The
 * file is written first: if that fails, the sign-in stays, or each start would remove it. Android removes both.
 */
async function forgetEarlierInstall() {
  if (Platform.OS !== 'ios') return;
  const installed = new File(Paths.document, 'installed');
  if (installed.exists) return;
  installed.writeSync('');
  const servers: Server[] = JSON.parse((await SecureStore.getItemAsync(SERVERS)) ?? '[]');
  for (const server of servers) await SecureStore.deleteItemAsync(tokenKey(server.id));
  await SecureStore.deleteItemAsync(CURRENT);
  await SecureStore.deleteItemAsync(SERVERS);
  await forgetPreferences();
}

// In the app's documents, so a new install shows the introduction again.
const introSeen = () => new File(Paths.document, 'local-network-intro');

/** Closes the introduction to the local network permission. It does not come back. */
export function closeLocalNetworkIntro() {
  set({ localNetworkIntro: false });
  try {
    introSeen().writeSync('');
  } catch (e) {
    console.warn('Could not save that the introduction was seen', e);
  }
}

/** Reads the servers, the one in use and its token. */
export async function loadSession() {
  await forgetEarlierInstall().catch((e) => console.warn('Could not remove what an earlier install kept', e));
  const servers: Server[] = JSON.parse((await SecureStore.getItemAsync(SERVERS)) ?? '[]');
  const currentId = await SecureStore.getItemAsync(CURRENT);
  const server = servers.find((s) => s.id === currentId) ?? null;
  const token = server ? await SecureStore.getItemAsync(tokenKey(server.id)) : null;
  // With a saved server, iOS has asked already.
  const localNetworkIntro = Platform.OS === 'ios' && !servers.length && !introSeen().exists;
  set({ loaded: true, servers, server, token, localNetworkIntro });
}

/** Uses this server (remembered, or its address updated), with its own token if it has one. */
export async function chooseServer(server: Server) {
  const servers = [server, ...state.servers.filter((s) => s.id !== server.id)];
  await SecureStore.setItemAsync(SERVERS, JSON.stringify(servers));
  await SecureStore.setItemAsync(CURRENT, server.id);
  const token = await SecureStore.getItemAsync(tokenKey(server.id));
  set({ servers, server, token, notice: null });
  // A saved server chosen from the list may not have been asked just now.
  void refreshServer();
}

/**
 * Reads the server's health again (when the app starts and comes back to the front), so a server that was updated
 * shows what it can do now. Kept as it was when it doesn't answer or another server answers there.
 */
export async function refreshServer() {
  const current = state.server;
  if (!current) return;
  const fresh = await checkServer(current.url, 5000);
  if (!fresh || fresh.id !== current.id || state.server?.id !== current.id) return;
  // Saved as it answers now, so the server list shows its version and refuses it when it's too old.
  const servers = state.servers.map((s) => (s.id === fresh.id ? fresh : s));
  await SecureStore.setItemAsync(SERVERS, JSON.stringify(servers));
  if (serverTooOld(fresh)) {
    set({ servers });
    await leaveServer();
    set({ notice: tooOldMessage(fresh) });
    return;
  }
  set({ servers, server: fresh });
}

export const tooOldMessage = (server: Server) => `This server (${server.version}) is too old for the app. Update it first.`;

/** Back to the server list. */
export async function leaveServer() {
  await SecureStore.deleteItemAsync(CURRENT);
  set({ server: null, token: null });
}

export async function signedIn(token: string) {
  if (!state.server) return;
  await SecureStore.setItemAsync(tokenKey(state.server.id), token);
  set({ token });
}

export async function signedOut() {
  if (state.server) await SecureStore.deleteItemAsync(tokenKey(state.server.id));
  set({ token: null });
}
