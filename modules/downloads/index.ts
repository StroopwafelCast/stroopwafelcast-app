import { requireOptionalNativeModule } from 'expo-modules-core';
import type { VideoPlayer } from 'expo-video';

export type TransferStatus = 'waiting' | 'running' | 'done' | 'failed';

/** Why a transfer that should move doesn't: the server's queue, Wi-Fi (it may not use mobile data), any connection. */
export type TransferWait = 'server' | 'wifi' | 'network';

/** Why a transfer failed: the server has no such conversion (ask again), signed out, the phone is full, or else. */
export type TransferCode = 'gone' | 'auth' | 'space' | 'failed';

/**
 * Where a transfer is (the phone's own downloader, modules/downloads): bytes and total of the server's file
 * (total -1 while unknown), seconds of film on the phone (a conversion fetched while it's written), the finished file.
 */
export type Transfer = {
  key: string;
  status: TransferStatus;
  waiting: TransferWait | null;
  /** Whether it may use mobile data. */
  metered: boolean;
  bytes: number;
  total: number;
  seconds: number;
  path: string | null;
  code: TransferCode | null;
  error: string | null;
};

export type StartOptions = {
  key: string;
  url: string;
  headers: Record<string, string>;
  /** The finished file's name in the downloads folder. */
  fileName: string;
  title: string;
  /** A server conversion fetched while it's written (indexed at the end); else a file as it is, with range requests. */
  growing: boolean;
  /** Seconds of film, for the notification's percentage. */
  duration: number;
  /** Whether it may use mobile data (else it waits for Wi-Fi); left out: as it was (a retry). */
  metered?: boolean;
};

type Native = {
  folder(): string;
  freeSpace(): number;
  /** Adds a transfer, or lets one with this key go on (keeping what it has). */
  start(options: StartOptions): void;
  query(keys: string[]): Transfer[];
  /** Stops a transfer and deletes what it wrote. */
  cancel(key: string): boolean;
  /** Forgets a finished transfer (the app has its file). */
  forget(key: string): boolean;
  /** Whether the phone is on mobile data (a metered network) now. */
  onMetered(): boolean;
  /** Lets a transfer use mobile data, or makes it wait for Wi-Fi. */
  setMetered(key: string, on: boolean): void;
  /** Stops downloads an earlier version of the app gave Android's DownloadManager. */
  cancelLegacy(ids: number[]): number;
  delete(fileName: string): boolean;
  /** iPhone only: plays the file's audio track at this place (expo-video can't tell two in one language apart). */
  selectAudio?(player: VideoPlayer, place: number): Promise<boolean>;
  /** iPhone only: leaves a folder (a plain path) out of the phone's backup. */
  keepOutOfBackup?(path: string): void;
  /** iPhone only: whether the download's progress was tapped (Lock Screen, Dynamic Island) since this was last asked. */
  takeTaskTap?(): boolean;
  /** iPhone only: such a tap with the app running. */
  addListener?(event: 'onTaskTap', listener: () => void): { remove(): void };
};

/** The phone's downloader; null where the module isn't built in: no downloads there. */
export const transfers: Native | null = requireOptionalNativeModule<Native>('Downloads');
