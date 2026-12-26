import * as SecureStore from 'expo-secure-store';

/** What this phone remembers between films: small values, read synchronously when a player starts. */
/**
 * Kept between films: the subtitle and quality picks, the download quality ceiling, mobile data for downloads, Auto's
 * limit on mobile data, the connection speeds Auto measured (per network), and subtitles of live channels on or off.
 */
const KEYS = ['subtitles', 'quality', 'downloadQuality', 'downloadMobileData', 'mobileQuality', 'speeds', 'liveSubtitles'] as const;
type Key = (typeof KEYS)[number];

export function stored(key: Key, fallback: string): string {
  try {
    return SecureStore.getItem(`stroopwafelcast.${key}`) ?? fallback;
  } catch {
    return fallback;
  }
}

export function store(key: Key, value: string) {
  SecureStore.setItemAsync(`stroopwafelcast.${key}`, value).catch(() => undefined);
}

export async function forgetPreferences() {
  for (const key of KEYS) await SecureStore.deleteItemAsync(`stroopwafelcast.${key}`);
}
