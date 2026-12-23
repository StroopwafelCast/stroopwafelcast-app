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

/** The part of a video's frame inside its black bars, as fractions of the frame. */
export type PictureArea = { x: number; y: number; width: number; height: number };

/**
 * Where a frame of `aspect` sits inside a box when the picture in it (`area`) is shown whole, as on the web: its black
 * bars may fall outside the box. Without an area, the frame itself is shown whole.
 */
export function frameRect(boxWidth: number, boxHeight: number, aspect: number, area: PictureArea | null): Rect {
  if (!area || area.width <= 0 || area.height <= 0) return containRect(boxWidth, boxHeight, aspect);
  const shown = containRect(boxWidth, boxHeight, (aspect * area.width) / area.height);
  const width = shown.width / area.width;
  const height = shown.height / area.height;
  return { x: shown.x - area.x * width, y: shown.y - area.y * height, width, height };
}

/**
 * A line's top, moved as little as keeps it on screen, a little off the lower edge; one taller than the screen keeps its
 * bottom, where the text is.
 */
export function keptInside(top: number, height: number, screen: number) {
  return Math.min(Math.max(0, top), screen * 0.97 - height);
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

/**
 * Where a file's picture subtitle lands on screen, as on the web. `unit` is placed on the `frame` it was authored for (a
 * Blu-ray's 1920 × 1080, a DVD's 720 × 576), `video` is the file's coded size, shown at `picture` inside the screen's
 * `box`. The frame is brought to the video's scale (a film encoded smaller, or cropped to its picture, keeps its frame's
 * proportions) and centred on it, so a cropped film's lines sit below its picture as authored; the coded pixels are
 * then stretched onto the picture (non-square DVD pixels too). Last, the unit is kept inside the box, so a line under a
 * wide film on a phone's screen isn't cut off.
 */
export function placeUnit(
  unit: Rect,
  frame: { width: number; height: number },
  video: { width: number; height: number },
  picture: Rect,
  box: { width: number; height: number },
): Rect {
  if (frame.width <= 0 || frame.height <= 0 || video.width <= 0 || video.height <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  // Frame pixels per coded pixel: the frame fitted around the video, which it covers along one side.
  const k = Math.min(frame.width / video.width, frame.height / video.height);
  const left = (frame.width / k - video.width) / 2;
  const top = (frame.height / k - video.height) / 2;
  const sx = picture.width / video.width;
  const sy = picture.height / video.height;
  const width = (unit.width / k) * sx;
  const height = (unit.height / k) * sy;
  const x = picture.x + (unit.x / k - left) * sx;
  const y = picture.y + (unit.y / k - top) * sy;
  return {
    x: Math.max(0, Math.min(x, box.width - width)),
    y: keptInside(y, height, box.height),
    width,
    height,
  };
}
