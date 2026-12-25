import { versionAtLeast } from './discovery';
import { type Server, useSession } from './session';

/**
 * Server features the app uses, as the server names them in its health (its `ServerFeatures`). The app shows one only
 * when the server lists it, so a newer app works with an older server (the server's docs/api-conventions.md, "Apps
 * and older servers").
 */
export type Feature =
  | 'sign-in-codes'
  | 'downloads'
  | 'dvd-downloads'
  | 'disc-problems'
  | 'watch-sync'
  | 'picture-subtitles'
  | 'hls-streams'
  | 'picture-area'
  | 'device-notices'
  | 'disc-extras'
  | 'provider-sign-in'
  | 'live-subtitles';

/** Whether the server lists the feature; false while its features haven't been read. */
export function hasFeature(server: Server | null, feature: Feature): boolean {
  return !!server?.features?.includes(feature);
}

export function useFeature(feature: Feature): boolean {
  return hasFeature(useSession().server, feature);
}

/** Whether the server asks for a newer app than this one (its health's minAppVersion). */
export function appTooOld(server: Server | null, appVersion: string): boolean {
  return !!server?.minAppVersion && !versionAtLeast(appVersion, server.minAppVersion);
}
