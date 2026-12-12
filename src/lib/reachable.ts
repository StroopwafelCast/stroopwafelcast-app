import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { checkServer } from './discovery';
import { session } from './session';

/**
 * Whether the server in use answers. The app goes offline when the phone has no network or the server doesn't answer
 * its health: the pages that need the server then say so and point to the downloads, which still play. It is checked
 * at start, on a change of network, back in the front, after a request that couldn't reach the server, and every
 * 15 s while it doesn't answer; the pages load again when it does.
 */
let reachable = true;
const listeners = new Set<() => void>();
let checking: Promise<boolean> | null = null;
let onReturn: (() => void) | null = null;

function set(next: boolean) {
  if (next === reachable) return;
  reachable = next;
  listeners.forEach((listener) => listener());
  if (next) onReturn?.();
}

export function serverReachable(): boolean {
  return reachable;
}

export function useServerReachable(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => reachable,
  );
}

/** Asks the server for its health (5 s); one question at a time. */
export function checkReachable(): Promise<boolean> {
  const server = session().server;
  if (!server) return Promise.resolve(true);
  checking ??= checkServer(server.url, 5000)
    .then((answer) => {
      set(answer !== null);
      return answer !== null;
    })
    .finally(() => {
      checking = null;
    });
  return checking;
}

/** Starts watching; [whenBack] runs each time the server answers again. Returns the stop. */
export function watchReachable(whenBack: () => void): () => void {
  onReturn = whenBack;
  const network = (connected: boolean | undefined) => {
    if (connected === false) set(false);
    else void checkReachable();
  };
  void getNetworkStateAsync()
    .then((state) => network(state.isConnected))
    .catch(() => checkReachable());
  const subscription = addNetworkStateListener((state) => network(state.isConnected));
  const front = AppState.addEventListener('change', (next) => next === 'active' && void checkReachable());
  const timer = setInterval(() => {
    if (!reachable && AppState.currentState === 'active') void checkReachable();
  }, 15_000);
  return () => {
    onReturn = null;
    subscription.remove();
    front.remove();
    clearInterval(timer);
  };
}
