import { palettedPng, pngUri } from '../png';

/** CRC-32 bit by bit (the encoder uses a table). */
function crc(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** The chunks of a PNG, their CRCs checked. */
function chunks(png: Uint8Array) {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const found: Record<string, Uint8Array> = {};
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    expect(view.getUint32(at + 8 + length)).toBe(crc(png.subarray(at + 4, at + 8 + length)));
    found[type] = png.subarray(at + 8, at + 8 + length);
    at += 12 + length;
  }
  return found;
}

/** zlib's stored blocks undone, the Adler-32 checked. */
function inflateSync(z: Uint8Array) {
  expect([z[0], z[1]]).toEqual([0x78, 0x01]);
  const out: number[] = [];
  let at = 2;
  for (let last = false; !last; ) {
    last = (z[at] & 1) === 1;
    const length = z[at + 1] | (z[at + 2] << 8);
    expect((z[at + 3] | (z[at + 4] << 8)) ^ 0xffff).toBe(length);
    out.push(...z.subarray(at + 5, at + 5 + length));
    at += 5 + length;
  }
  let a = 1;
  let b = 0;
  for (const v of out) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
  }
  expect(new DataView(z.buffer, z.byteOffset).getUint32(at)).toBe(((b << 16) | a) >>> 0);
  return out;
}

describe('palettedPng', () => {
  it('writes the size, the palette with its alpha, and 4-bit rows', () => {
    const indices = new Uint8Array([0, 1, 2, 3, 4, 0, 7, 1, 2]);
    const colours: [number, number, number, number][] = [
      [0, 0, 0, 0],
      [255, 255, 255, 255],
      [10, 20, 30, 128],
      [1, 2, 3, 4],
      [9, 9, 9, 9],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [200, 100, 50, 170],
    ];
    const c = chunks(palettedPng(3, 3, indices, colours));
    expect([...c.IHDR.subarray(0, 8)]).toEqual([0, 0, 0, 3, 0, 0, 0, 3]);
    expect([...c.IHDR.subarray(8)]).toEqual([4, 3, 0, 0, 0]);
    expect([...c.PLTE.subarray(21, 24)]).toEqual([200, 100, 50]);
    expect([...c.tRNS]).toEqual([0, 255, 128, 4, 9, 0, 0, 170]);
    // Rows: a filter byte, then two pixels a byte (the odd one out in the high nibble).
    expect([...inflateSync(c.IDAT)]).toEqual([0, 0x01, 0x20, 0, 0x34, 0x00, 0, 0x71, 0x20]);
    expect(c.IEND.length).toBe(0);
  });

  it('splits rows longer than a stored block holds', () => {
    const width = 400;
    const height = 400; // 80 400 bytes of rows: two stored blocks
    const indices = new Uint8Array(width * height).map((_, i) => i % 3);
    const c = chunks(
      palettedPng(width, height, indices, [
        [0, 0, 0, 0],
        [1, 1, 1, 255],
        [2, 2, 2, 255],
      ]),
    );
    const rows = inflateSync(c.IDAT);
    expect(rows.length).toBe((width / 2 + 1) * height);
    expect(rows[1 + 201]).toBe(((width % 3) << 4) | ((width + 1) % 3));
  });

  it('makes a data URI', () => {
    const uri = pngUri(palettedPng(1, 1, new Uint8Array([0]), [[0, 0, 0, 0]]));
    expect(uri.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true);
  });
});
