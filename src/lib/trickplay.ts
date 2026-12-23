import type { components } from '@/api/schema';

/** A video's seek previews: `count` of `total` thumbnails made, one per `interval` seconds, in sheets of columns × rows. */
export type Trickplay = components['schemas']['TrickplayInfo'];

/** Where a thumbnail is: its sheet's path and size, and its place in it (pixels of the sheet). */
export type Thumbnail = {
  path: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sheetWidth: number;
  sheetHeight: number;
};

/** A sheet's path: the version (the file's stamp) makes it cacheable for good. */
export function sheetPath(fileId: string, info: Trickplay, sheet: number) {
  return `/api/files/${fileId}/trickplay/${sheet}.webp?v=${encodeURIComponent(info.version)}`;
}

/** How many sheets are made so far. */
export function sheetsMade(info: Trickplay) {
  return Math.ceil(info.count / (info.columns * info.rows));
}

/** The sheets made so far: each one's path on the server, and its name beside a download. */
export function sheetFiles(fileId: string, info: Trickplay): { path: string; name: string }[] {
  return Array.from({ length: sheetsMade(info) }, (_, n) => ({ path: sheetPath(fileId, info, n), name: `preview-${n}.webp` }));
}

/** The thumbnail for `seconds` into the video, or null when it isn't made yet. */
export function tileAt(fileId: string, info: Trickplay, seconds: number): Thumbnail | null {
  if (info.interval <= 0 || info.count <= 0) return null;
  const index = Math.min(info.total - 1, Math.max(0, Math.floor(seconds / info.interval)));
  if (index >= info.count) return null;
  const perSheet = info.columns * info.rows;
  const sheet = Math.floor(index / perSheet);
  const inSheet = index % perSheet;
  // The last sheet is only as tall as its rows.
  const tiles = Math.min(perSheet, info.total - sheet * perSheet);
  return {
    path: sheetPath(fileId, info, sheet),
    x: (inSheet % info.columns) * info.width,
    y: Math.floor(inSheet / info.columns) * info.height,
    width: info.width,
    height: info.height,
    sheetWidth: info.columns * info.width,
    sheetHeight: Math.ceil(tiles / info.columns) * info.height,
  };
}
