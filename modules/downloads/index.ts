import { requireOptionalNativeModule } from 'expo-modules-core';

export type TransferStatus = 'pending' | 'running' | 'paused' | 'done' | 'failed';

/** Where a transfer is (Android's DownloadManager): reason is an HTTP status, or one of its ERROR_ or PAUSED_ codes. */
export type Transfer = { id: number; status: TransferStatus; bytes: number; total: number; reason: number };

type Native = {
  folder(): string;
  freeSpace(): number;
  enqueue(options: { url: string; headers: Record<string, string>; fileName: string; title: string; allowMetered: boolean }): number;
  query(ids: number[]): Transfer[];
  cancel(id: number): boolean;
  finish(id: number, fileName: string): string;
  delete(fileName: string): boolean;
};

/** The phone's download service; null where the module isn't built in (iOS for now): no downloads there. */
export const transfers: Native | null = requireOptionalNativeModule<Native>('Downloads');

/** DownloadManager's reasons worth naming (its PAUSED_ and ERROR_ constants). */
export const REASON = {
  waitingToRetry: 1,
  waitingForNetwork: 2,
  queuedForWifi: 3,
  insufficientSpace: 1006,
  cannotResume: 1008,
} as const;
