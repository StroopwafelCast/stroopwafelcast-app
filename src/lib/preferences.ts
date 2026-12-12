import * as SecureStore from 'expo-secure-store';

/** What this phone remembers between films: small values, read synchronously when a player starts. */
/** Kept between films: the subtitle and quality picks, the download quality ceiling, mobile data for downloads. */
type Key = 'subtitles' | 'quality' | 'downloadQuality' | 'downloadMobileData' | 'downloadNotificationsAsked';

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
