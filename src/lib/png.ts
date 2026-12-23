/**
 * A paletted PNG (4 bits a pixel, up to 16 colours with their alpha), for pictures the app draws itself (a DVD's
 * subtitles and menu highlights) and shows as an image: no canvas in React Native. The data isn't compressed (zlib's
 * stored blocks): these pictures are small and change often, and making them has to be quick.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, from: number, to: number): number {
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length;) {
    // Sums stay below 2^31 for 5552 bytes at a time.
    const end = Math.min(bytes.length, i + 5552);
    for (; i < end; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** zlib around stored (uncompressed) deflate blocks of at most 65535 bytes. */
function zlibStored(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / 65535));
  const out = new Uint8Array(2 + blocks * 5 + data.length + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let at = 2;
  for (let i = 0; i < blocks; i++) {
    const start = i * 65535;
    const length = Math.min(65535, data.length - start);
    out[at++] = i === blocks - 1 ? 1 : 0;
    out[at++] = length & 0xff;
    out[at++] = length >> 8;
    out[at++] = ~length & 0xff;
    out[at++] = (~length >> 8) & 0xff;
    out.set(data.subarray(start, start + length), at);
    at += length;
  }
  const sum = adler32(data);
  out[at++] = sum >>> 24;
  out[at++] = (sum >> 16) & 0xff;
  out[at++] = (sum >> 8) & 0xff;
  out[at++] = sum & 0xff;
  return out;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * The PNG of a `width` × `height` picture whose pixels are `indices` (0–15, rows top to bottom) into `colours`
 * ([r, g, b, alpha], 0–255).
 */
export function palettedPng(
  width: number,
  height: number,
  indices: Uint8Array,
  colours: readonly (readonly [number, number, number, number])[],
): Uint8Array {
  if (colours.length < 1 || colours.length > 16) throw new Error('A paletted PNG takes 1 to 16 colours.');
  const rowBytes = Math.ceil(width / 2);
  const raw = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (rowBytes + 1); // filter byte 0: none
    for (let x = 0; x < width; x++) {
      const v = indices[y * width + x] & 0xf;
      raw[row + 1 + (x >> 1)] |= x & 1 ? v : v << 4;
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([4, 3, 0, 0, 0], 8); // 4 bits, paletted, deflate, no filter method, not interlaced
  const plte = new Uint8Array(colours.length * 3);
  const trns = new Uint8Array(colours.length);
  colours.forEach(([r, g, b, a], i) => {
    plte.set([r, g, b], i * 3);
    trns[i] = a;
  });
  const chunks: [string, Uint8Array][] = [
    ['IHDR', header],
    ['PLTE', plte],
    ['tRNS', trns],
    ['IDAT', zlibStored(raw)],
    ['IEND', new Uint8Array(0)],
  ];
  const size = SIGNATURE.length + chunks.reduce((n, [, data]) => n + 12 + data.length, 0);
  const out = new Uint8Array(size);
  const outView = new DataView(out.buffer);
  out.set(SIGNATURE, 0);
  let at = SIGNATURE.length;
  for (const [type, data] of chunks) {
    outView.setUint32(at, data.length);
    for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i);
    out.set(data, at + 8);
    outView.setUint32(at + 8 + data.length, crc32(out, at + 4, at + 8 + data.length));
    at += 12 + data.length;
  }
  return out;
}

/** Bytes as a `data:image/png;base64,` URI. */
export function pngUri(png: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < png.length; i += 0x8000) binary += String.fromCharCode(...png.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(binary)}`;
}
