import { frameRect, keptInside, placeUnit } from '../picture-rect';

describe('picture subtitle placement', () => {
  const line = { x: 760, y: 950, width: 400, height: 60 };
  const hd = { width: 1920, height: 1080 };

  it('puts a unit where it was authored on a film of the frame’s size', () => {
    expect(placeUnit(line, hd, hd, { x: 0, y: 0, width: 960, height: 540 }, { width: 960, height: 540 })).toEqual({
      x: 380,
      y: 475,
      width: 200,
      height: 30,
    });
  });

  it('keeps a smaller encode’s lines in the same place', () => {
    const at = placeUnit(line, hd, { width: 1280, height: 720 }, { x: 0, y: 0, width: 960, height: 540 }, { width: 960, height: 540 });
    expect(at).toEqual({ x: 380, y: 475, width: 200, height: 30 });
  });

  it('puts a cropped film’s lines below its picture, as on the frame', () => {
    const at = placeUnit(line, hd, { width: 1920, height: 800 }, { x: 0, y: 140, width: 1920, height: 800 }, hd);
    expect([at.x, at.y]).toEqual([760, 950]);
  });

  it('keeps a line on a wide phone’s screen when the frame reaches past it', () => {
    const at = placeUnit(line, hd, { width: 1920, height: 800 }, { x: 0, y: 0, width: 2400, height: 1000 }, { width: 2400, height: 1000 });
    expect(at.y).toBe(970 - at.height);
  });

  it('stretches a DVD’s frame onto its wide picture', () => {
    const sd = { width: 720, height: 576 };
    const at = placeUnit(
      { x: 360, y: 500, width: 360, height: 40 },
      sd,
      sd,
      { x: 0, y: 0, width: 1024, height: 576 },
      { width: 1024, height: 576 },
    );
    expect(at).toEqual({ x: 512, y: 500, width: 512, height: 40 });
  });
});

describe('black bars off the screen', () => {
  const wide = { x: 0, y: 0.125, width: 1, height: 0.75 }; // a 16:9 frame, a 2.37:1 picture

  it('fills a wide phone with the picture', () => {
    const at = frameRect(2400, 1080, 16 / 9, wide);
    expect(at.width).toBeCloseTo(2400);
    expect(at.x).toBeCloseTo(0);
    expect(0.75 * at.height).toBeCloseTo(1012.5);
    expect(at.y + 0.125 * at.height).toBeCloseTo((1080 - 1012.5) / 2);
  });

  it('shows the whole frame without bars', () => {
    expect(frameRect(2400, 900, 16 / 9, null)).toEqual({ x: 400, y: 0, width: 1600, height: 900 });
  });

  it('keeps a line from the bar on the screen', () => {
    const hd = { width: 1920, height: 1080 };
    const box = { width: 2400, height: 1000 };
    const at = placeUnit({ x: 760, y: 980, width: 400, height: 60 }, hd, hd, frameRect(box.width, box.height, 16 / 9, wide), box);
    expect(at.y + at.height).toBeCloseTo(970);
    expect(keptInside(-100, 1200, 1000)).toBe(-230);
  });
});
