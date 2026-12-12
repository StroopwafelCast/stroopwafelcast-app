import {
  buttonsFor,
  decodePixels,
  forcedPress,
  type Button,
  type Highlight,
  type Overlay,
  paint,
  selectable,
} from '../overlay';
import { containRect, fromStorage, toStorage } from '../picture-rect';

const encode = (pairs: number[]) => btoa(String.fromCharCode(...pairs));

function button(number: number, x1: number, y1: number, x2: number, y2: number, rest: Partial<Button> = {}): Button {
  return {
    number,
    colourTable: 1,
    x1,
    y1,
    x2,
    y2,
    autoAction: false,
    up: 0,
    down: 0,
    left: 0,
    right: 0,
    command: '',
    ...rest,
  };
}

describe('overlay pixels', () => {
  it('expands (value, run − 1) pairs', () => {
    expect([...decodePixels(encode([0, 2, 3, 0, 1, 1]), 6)]).toEqual([0, 0, 0, 3, 1, 1]);
  });

  it('paints the overlay’s own colours, and the colour table inside the highlighted button', () => {
    // Outside buttons nothing shows; the table 000047a0 puts palette 0 (red) at alpha 10/15 on pattern pixels (value 1),
    // 7/15 on value 2 and 4/15 on value 3.
    const overlay: Overlay = {
      stream: 0,
      start: 0,
      end: null,
      forced: false,
      x: 10,
      y: 20,
      width: 4,
      height: 2,
      colours: [0, 0, 0, 0],
      contrasts: [0, 0, 0, 0],
      pixels: encode([0, 0, 1, 0, 2, 0, 3, 0, 1, 3]),
    };
    const highlight: Highlight = {
      start: 0,
      end: null,
      selectEnd: null,
      forcedSelect: 0,
      forcedActivate: 0,
      colours: [{ select: 0x000047a0, action: 0x111047a0 }],
      groups: [{ displayType: 1, buttons: [button(1, 10, 20, 13, 20)] }],
    };
    const palette = ['#b51625', '#f7f7f7'];
    const pixels = decodePixels(overlay.pixels, 8);
    const selected = paint(overlay, pixels, palette, highlight, buttonsFor(highlight, true), {
      number: 1,
      activated: false,
    });
    expect(selected).toMatchObject({ x: 10, y: 20, width: 4, height: 2 });
    // The top row is inside the button (lit colours, 4–7), the bottom row outside (its own, 0–3).
    expect([...selected.indices]).toEqual([4, 5, 6, 7, 1, 1, 1, 1]);
    expect(selected.colours.slice(4)).toEqual([
      [181, 22, 37, 0],
      [181, 22, 37, 170],
      [181, 22, 37, 119],
      [181, 22, 37, 68],
    ]);
    expect(selected.colours[1][3]).toBe(0);
    // Pressed: the action colours (palette 1, white).
    const pressed = paint(overlay, pixels, palette, highlight, buttonsFor(highlight, true), {
      number: 1,
      activated: true,
    });
    expect(pressed.colours[5]).toEqual([247, 247, 247, 170]);
  });

  it('takes the 16:9 layout of the buttons on a 16:9 picture', () => {
    const highlight = {
      groups: [
        { displayType: 4, buttons: [button(1, 0, 0, 1, 1)] },
        { displayType: 1, buttons: [button(1, 5, 5, 9, 9)] },
      ],
    } as unknown as Highlight;
    expect(buttonsFor(highlight, true)[0].x1).toBe(5);
    expect(buttonsFor(highlight, false)[0].x1).toBe(0);
  });
});

describe('the picture’s rectangle', () => {
  it('letterboxes a 16:9 picture on a 4:3 box and maps points to storage pixels and back', () => {
    const rect = containRect(800, 600, 16 / 9);
    expect(rect).toEqual({ x: 0, y: 75, width: 800, height: 450 });
    expect(toStorage(rect, { width: 720, height: 576 }, 400, 300)).toEqual({
      x: 360,
      y: 288,
    });
    expect(toStorage(rect, { width: 720, height: 576 }, 400, 10)).toBeNull();
    expect(fromStorage(rect, { width: 720, height: 576 }, { x: 360, y: 288, width: 72, height: 64 })).toEqual({
      x: 400,
      y: 300,
      width: 80,
      height: 50,
    });
  });
});

describe('menu timers', () => {
  const timed = (selectEnd: number | null, forcedActivate = 2) =>
    ({
      start: 0,
      end: null,
      selectEnd,
      forcedSelect: 0,
      forcedActivate,
      colours: [],
      groups: [],
    }) as Highlight;

  it('press the forced button once picking ends, not before', () => {
    expect(forcedPress(timed(30), 29.9, 60)).toBe(0);
    expect(forcedPress(timed(30), 30, 60)).toBe(2);
    expect(forcedPress(timed(30, 0), 31, 60)).toBe(0);
    expect(forcedPress(timed(null), 99, 60)).toBe(0);
  });

  it('stop picking at the select end, but not past the cell’s picture (its still holds the clock)', () => {
    expect(selectable(timed(30), 10, 60)).toBe(true);
    expect(selectable(timed(30), 31, 60)).toBe(false);
    expect(selectable(timed(30), 31, 2)).toBe(true);
    expect(forcedPress(timed(30), 31, 2)).toBe(0);
    expect(selectable(null, 0, 2)).toBe(false);
  });
});
