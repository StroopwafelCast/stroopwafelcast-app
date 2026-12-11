import * as SecureStore from 'expo-secure-store';

/** What this phone remembers between films: small values, read synchronously when a player starts. */
export function stored(key: 'subtitles' | 'quality', fallback: string): string {
  try {
    return SecureStore.getItem(`stroopwafelcast.${key}`) ?? fallback;
  } catch {
    return fallback;
  }
}

export function store(key: 'subtitles' | 'quality', value: string) {
  SecureStore.setItemAsync(`stroopwafelcast.${key}`, value).catch(() => undefined);
}
