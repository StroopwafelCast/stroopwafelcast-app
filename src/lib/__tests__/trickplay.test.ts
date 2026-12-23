import { sheetFiles, sheetPath, sheetsMade, tileAt, type Trickplay } from '../trickplay';

const info: Trickplay = { interval: 10, width: 320, height: 180, columns: 10, rows: 10, count: 150, total: 230, version: 'v 1', picture: null, finer: false };

it('finds a thumbnail in its sheet', () => {
  expect(tileAt('f1', info, 0)).toMatchObject({ path: '/api/files/f1/trickplay/0.webp?v=v%201', x: 0, y: 0 });
  expect(tileAt('f1', info, 125)).toMatchObject({ x: 2 * 320, y: 180, sheetWidth: 3200, sheetHeight: 1800 });
  expect(tileAt('f1', info, 1009)).toMatchObject({ path: sheetPath('f1', info, 1), x: 0, y: 0 });
});

it('has nothing for a moment not made yet', () => {
  expect(tileAt('f1', info, 1500)).toBeNull();
  expect(tileAt('f1', { ...info, count: 0 }, 0)).toBeNull();
});

it('keeps the last sheet as tall as its rows', () => {
  const done = { ...info, count: 230 };
  expect(tileAt('f1', done, 2205)).toMatchObject({ path: sheetPath('f1', done, 2), sheetHeight: 3 * 180 });
  expect(tileAt('f1', done, 99_999)).toMatchObject({ x: 9 * 320, y: 2 * 180 });
});

it('names the files of the sheets made, by their paths', () => {
  expect(sheetFiles('f1', info)).toEqual([
    { path: sheetPath('f1', info, 0), name: 'preview-0.webp' },
    { path: sheetPath('f1', info, 1), name: 'preview-1.webp' },
  ]);
  expect(sheetFiles('f1', { ...info, count: 0 })).toEqual([]);
});

it('counts the sheets made', () => {
  expect(sheetsMade(info)).toBe(2);
  expect(sheetsMade({ ...info, count: 230 })).toBe(3);
});
