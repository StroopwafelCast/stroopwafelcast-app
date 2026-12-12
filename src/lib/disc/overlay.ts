import type { Schemas } from '@/api/client';

export type MenuCell = Schemas['DvdMenuCell'];
export type Highlight = Schemas['DvdMenuHighlight'];
export type Button = Schemas['DvdMenuButton'];
export type Overlay = Schemas['DvdMenuOverlay'];

/** Display types of button groups: 0 normal (4:3), 1 wide (16:9), 2 letterbox, 4 pan-scan. */
const WIDE = 1;
const NORMAL = 0;

/** The overlay's pixel values (0–3), from the (value, run − 1) pairs the server sends. */
export function decodePixels(base64: string, length: number): Uint8Array {
  const raw = atob(base64);
  const out = new Uint8Array(length);
  let at = 0;
  for (let i = 0; i + 1 < raw.length && at < length; i += 2) {
    const value = raw.charCodeAt(i);
    const run = raw.charCodeAt(i + 1) + 1;
    out.fill(value, at, Math.min(length, at + run));
    at += run;
  }
  return out;
}

/** The buttons laid out for a 16:9 screen showing a 16:9 picture (else the normal or the first layout). */
export function buttonsFor(highlight: Highlight | null, widescreen: boolean): Button[] {
  if (!highlight) return [];
  const groups = highlight.groups;
  const group =
    (widescreen ? groups.find((g) => g.displayType === WIDE) : undefined) ??
    groups.find((g) => g.displayType === NORMAL) ??
    groups[0];
  return group?.buttons ?? [];
}

/** The highlight in effect at `time` seconds into the cell. */
export function highlightAt(cell: MenuCell, time: number): Highlight | null {
  let current: Highlight | null = null;
  for (const h of cell.highlights) {
    if (h.start <= time + 0.05 && (h.end == null || time < h.end)) current = h;
  }
  // Before any starts (a fraction of a second into the cell), the first one: a still shows its buttons at once.
  return current ?? (cell.still ? (cell.highlights[0] ?? null) : null);
}

/**
 * When picking ends in this cell (BTN_SL_E_PTM), or null when it doesn't. A player's clock stands still while a menu
 * holds its still, so a select end past the cell's own picture never comes.
 */
function selectEnd(highlight: Highlight, duration: number) {
  return highlight.selectEnd != null && highlight.selectEnd <= duration + 0.05 ? highlight.selectEnd : null;
}

/** Whether the highlight's buttons can still be picked at `time` (seconds into a cell of `duration`). */
export function selectable(highlight: Highlight | null, time: number, duration: number) {
  if (!highlight) return false;
  const end = selectEnd(highlight, duration);
  return end === null || time < end;
}

/**
 * The button the disc presses by itself at `time`, or 0: its forced button (FOAC_BTNN) once picking has ended, a
 * menu's timeout (DVD authoring tools' "after 60 s, play the film").
 */
export function forcedPress(highlight: Highlight | null, time: number, duration: number) {
  if (!highlight || highlight.forcedActivate <= 0) return 0;
  const end = selectEnd(highlight, duration);
  return end !== null && time >= end ? highlight.forcedActivate : 0;
}

/**
 * The overlay of subpicture `stream` at `time`. Menus put the 16:9 layout in its own stream; the PGC says which stream
 * that is (`physical`), else the first overlay there is.
 */
export function overlayAt(cell: MenuCell, time: number, physical: number | null): Overlay | null {
  const candidates = cell.overlays.filter((o) => physical === null || o.stream === physical);
  const list = candidates.length ? candidates : cell.overlays;
  let current: Overlay | null = null;
  for (const o of list) {
    if (o.start <= time + 0.05 && (o.end == null || time < o.end)) current = o;
  }
  return current ?? (cell.still ? (list[0] ?? null) : null);
}

/** "#rrggbb" → [r, g, b]. */
function rgb(hex: string | undefined): [number, number, number] {
  if (!hex || hex.length !== 7) return [0, 0, 0];
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

export type ButtonState = { number: number; activated: boolean } | null;

/** An RGBA colour, alpha 0–255. */
export type Colour = [number, number, number, number];

/**
 * An overlay as a paletted picture of its own rectangle: `indices` (one per pixel, rows top to bottom) into `colours`.
 * Entries 0–3 are the overlay's own colours for pixel values 0–3, entries 4–7 those of the highlighted button (its
 * colour table's select or, while pressed, action colours), used inside its rectangle.
 */
export type Paletted = {
  x: number;
  y: number;
  width: number;
  height: number;
  indices: Uint8Array;
  colours: Colour[];
};

/**
 * Paints an overlay: every pixel takes its palette colour and alpha from the overlay's own colours, except inside the
 * highlighted button, where its colour table's select (or, while pressed, action) colours apply. Index nibbles go 3,
 * 2, 1, 0 from the top of each 16 bits.
 */
export function paint(
  overlay: Overlay,
  pixels: Uint8Array,
  palette: readonly string[],
  highlight: Highlight | null,
  buttons: readonly Button[],
  state: ButtonState,
): Paletted {
  const colours = palette.map(rgb);
  const own: Colour[] = [0, 1, 2, 3].map((v) => {
    const [r, g, b] = colours[overlay.colours[v] ?? 0] ?? [0, 0, 0];
    return [r, g, b, Math.round(((overlay.contrasts[v] ?? 0) * 255) / 15)];
  });
  const button = state ? buttons.find((b) => b.number === state.number) : undefined;
  const table = button && highlight && button.colourTable > 0 ? highlight.colours[button.colourTable - 1] : undefined;
  const word = table ? (state!.activated ? table.action : table.select) : 0;
  const lit: Colour[] = [0, 1, 2, 3].map((v) => {
    const [r, g, b] = colours[Math.floor(word / 2 ** (16 + 4 * v)) & 0xf] ?? [0, 0, 0];
    return [r, g, b, Math.round((((word >> (4 * v)) & 0xf) * 255) / 15)];
  });
  const { x, y, width, height } = overlay;
  const indices = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const sy = y + row;
    const rowInside = !!table && !!button && sy >= button.y1 && sy <= button.y2;
    for (let col = 0; col < width; col++) {
      const value = pixels[row * width + col] & 3;
      const sx = x + col;
      indices[row * width + col] = rowInside && sx >= button!.x1 && sx <= button!.x2 ? 4 + value : value;
    }
  }
  return { x, y, width, height, indices, colours: [...own, ...lit] };
}
