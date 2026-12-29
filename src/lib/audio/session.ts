import { type AudioMetadata, setAudioModeAsync } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';

import { fetchClient, type ImageRef, serverHeaders, serverUrl } from '@/api/client';
import { imagePath } from '@/lib/images';

let ready: Promise<void> | null = null;

/** Sound that goes on with the screen locked and the ringer off, and that stops other apps' sound. */
export function prepareAudio(): Promise<void> {
  ready ??= setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMixPersistent' }).catch((e) => {
    ready = null;
    console.warn('Could not set the audio mode', e);
  });
  return ready;
}

export const newPlayerId = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** The lock screen's picture, in pixels. */
const ARTWORK = 500;

/** The lock screen loads its picture without the sign-in token, so it gets a file: saved once for each picture. */
async function artworkFile(image: ImageRef): Promise<string | undefined> {
  try {
    const folder = new Directory(Paths.cache, 'artwork');
    if (!folder.exists) folder.create({ intermediates: true });
    const file = new File(folder, `${image.id}-${image.hash}`);
    if (!file.exists) await File.downloadFileAsync(serverUrl(imagePath(image, ARTWORK)), file, { headers: serverHeaders(), idempotent: true });
    return file.uri;
  } catch {
    return undefined;
  }
}

/** Shows this on the lock screen: the words at once, with the picture when it's there. `still`: whether it still plays. */
export async function showOnLockScreen(
  metadata: AudioMetadata,
  image: ImageRef | null | undefined,
  show: (metadata: AudioMetadata) => void,
  still: () => boolean,
) {
  show(metadata);
  const artworkUrl = image ? await artworkFile(image) : undefined;
  if (artworkUrl && still()) show({ ...metadata, artworkUrl });
}

const HEARTBEAT_MS = 15_000;

type Playing = { player: string; paused: boolean } & ({ trackId: string; positionTicks: number } | { stationId: string });

/**
 * What Administration → Activity shows, sent with the player's own updates: Android stops the app's timers in the
 * background, while the sound and its updates go on.
 */
export function createActivity() {
  let last: { at: number; key: string; state: Playing } | null = null;
  const send = (state: Playing, stopped: boolean) => {
    const track = 'trackId' in state ? state : null;
    fetchClient
      .POST('/api/activity', {
        body: {
          player: state.player,
          kind: track ? 'Music' : 'Radio',
          itemId: track?.trackId ?? null,
          channelId: null,
          stationId: 'stationId' in state ? state.stationId : null,
          positionTicks: track && !stopped ? track.positionTicks : null,
          paused: state.paused,
          method: null,
          stopped,
        },
      })
      .catch(() => undefined);
  };
  return {
    report(state: Playing) {
      const key = `${'trackId' in state ? state.trackId : state.stationId} ${state.paused}`;
      if (last && last.key === key && Date.now() - last.at < HEARTBEAT_MS) return;
      last = { at: Date.now(), key, state };
      send(state, false);
    },
    stop() {
      if (last) send(last.state, true);
      last = null;
    },
  };
}
