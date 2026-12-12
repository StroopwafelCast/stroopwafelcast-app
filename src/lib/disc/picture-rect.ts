/** A rectangle in layout pixels. */
export type Rect = { x: number; y: number; width: number; height: number };

/** Where a picture of `aspect` (width / height) sits inside a box when shown whole (contain). */
export function containRect(boxWidth: number, boxHeight: number, aspect: number): Rect {
  if (boxWidth <= 0 || boxHeight <= 0 || aspect <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  let width = boxWidth;
  let height = boxWidth / aspect;
  if (height > boxHeight) {
    height = boxHeight;
    width = boxHeight * aspect;
  }
  return {
    x: (boxWidth - width) / 2,
    y: (boxHeight - height) / 2,
    width,
    height,
  };
}

/** A point in the box → the disc's storage pixels (720 × 576 for PAL), or null outside the picture. */
export function toStorage(rect: Rect, storage: { width: number; height: number }, x: number, y: number) {
  if (x < rect.x || y < rect.y || x > rect.x + rect.width || y > rect.y + rect.height) return null;
  return {
    x: ((x - rect.x) / rect.width) * storage.width,
    y: ((y - rect.y) / rect.height) * storage.height,
  };
}

/**
 * Where a rectangle of the storage frame (an overlay's) lands in the picture's rectangle: the frame is stretched over the
 * picture, as a DVD player shows it.
 */
export function fromStorage(picture: Rect, storage: { width: number; height: number }, part: Rect): Rect {
  const sx = picture.width / storage.width;
  const sy = picture.height / storage.height;
  return {
    x: picture.x + part.x * sx,
    y: picture.y + part.y * sy,
    width: part.width * sx,
    height: part.height * sy,
  };
}
