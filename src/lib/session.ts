import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

/** A server the app has used: found again by its id when its address changes (lib/discovery.ts). */
export type Server = { id: string; url: string; version: string };

type State = {
  /** False until the stored servers and token have been read. */
  loaded: boolean;
  servers: Server[];
  server: Server | null;
  token: string | null;
};

// SecureStore keys: letters, digits, ".", "-" and "_".
const SERVERS = 'stroopwafelcast.servers';
const CURRENT = 'stroopwafelcast.server';
const tokenKey = (serverId: string) => `stroopwafelcast.token.${serverId}`;

let state: State = { loaded: false, servers: [], server: null, token: null };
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

/** Reads the servers, the one in use and its token. */
export async function loadSession() {
  const servers: Server[] = JSON.parse((await SecureStore.getItemAsync(SERVERS)) ?? '[]');
  const currentId = await SecureStore.getItemAsync(CURRENT);
  const server = servers.find((s) => s.id === currentId) ?? null;
  const token = server ? await SecureStore.getItemAsync(tokenKey(server.id)) : null;
  set({ loaded: true, servers, server, token });
}

/** Uses this server (remembered, or its address updated), with its own token if it has one. */
export async function chooseServer(server: Server) {
  const servers = [server, ...state.servers.filter((s) => s.id !== server.id)];
  await SecureStore.setItemAsync(SERVERS, JSON.stringify(servers));
  await SecureStore.setItemAsync(CURRENT, server.id);
  const token = await SecureStore.getItemAsync(tokenKey(server.id));
  set({ servers, server, token });
}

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
