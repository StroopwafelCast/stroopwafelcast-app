import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType } from 'expo-network';
import { useSyncExternalStore } from 'react';

import { store, stored } from './preferences';

/**
 * Whether the phone is on mobile data (the cellular network, not Wi-Fi or a cable), followed as it changes: Auto keeps to
 * the viewer's limit there (auto-quality.ts, `capped`).
 */
let cellular = false;
let watching = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === cellular) return;
  cellular = next;
  listeners.forEach((l) => l());
}

/** Starts following the network (the root layout, at start), so the first film already knows. */
export function watch() {
  if (watching) return;
  watching = true;
  void getNetworkStateAsync()
    .then((s) => set(s.type === NetworkStateType.CELLULAR))
    .catch(() => undefined);
  addNetworkStateListener((s) => set(s.type === NetworkStateType.CELLULAR));
}

export function onMobileData(): boolean {
  watch();
  return cellular;
}

export function useMobileData(): boolean {
  watch();
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => cellular,
  );
}

/** Auto's largest size on mobile data, or none. */
export type MobileLimit = '1080' | '720' | '480' | null;

/** The viewer's limit (Account): 720p unless changed (the user's call, 2026-12-13). */
export function mobileLimit(): MobileLimit {
  const value = stored('mobileQuality', '720');
  return value === '1080' || value === '720' || value === '480' ? value : null;
}

export function setMobileLimit(limit: MobileLimit) {
  store('mobileQuality', limit ?? 'none');
}
