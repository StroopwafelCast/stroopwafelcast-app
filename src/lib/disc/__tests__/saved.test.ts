import { menuKeys, programOnPhone } from '../saved';
import type { Pgc, Program } from '../vm';

const video = { widescreen: true, pal: true, width: 720, height: 576 };

function pgc(keys: (string | null)[]): Pgc {
  return {
    duration: keys.length,
    programs: [1],
    cells: keys.map((key) => ({ duration: 1, still: 255, command: 0, key, blockMode: 0, blockType: 0 })),
    pre: [],
    post: [],
    cellCommands: [],
    next: 0,
    prev: 0,
    goUp: 0,
    still: 0,
    mode: 0,
    audio: [0, null, null, null, null, null, null, null],
    subpictures: [],
    palette: [],
  };
}

function titleSet(number: number, menus: Program['titleSets'][number]['menus']): Program['titleSets'][number] {
  return { number, menus, pgcs: [], parts: [], video, menuVideo: video, audio: [], subpictures: [] };
}

function program(state: string | null = null, position = 0): Program {
  return {
    fileId: 'f',
    itemId: 'i',
    mainTitle: '2:1',
    state,
    position,
    vmg: {
      firstPlay: pgc([]),
      titles: [],
      menus: [{ language: 'en', pgcs: [{ menuType: 2, entry: true, pgc: pgc(['vmgm-1-2']) }] }],
      menuVideo: video,
      regionMask: 0,
    },
    titleSets: [
      titleSet(1, [{ language: 'en', pgcs: [{ menuType: 3, entry: true, pgc: pgc(['vtsm1-1-9']) }] }]),
      titleSet(2, [
        { language: 'en', pgcs: [{ menuType: 3, entry: true, pgc: pgc(['vtsm2-1-9', null, 'vtsm2-10-19']) }] },
        { language: 'fr', pgcs: [{ menuType: 3, entry: true, pgc: pgc(['vtsm2-1-9', 'vtsm2-20-29']) }] },
      ]),
    ],
  };
}

describe('menuKeys', () => {
  it('keeps the disc’s menus and the main title set’s, every language, each once', () => {
    expect(menuKeys(program())).toEqual(['vmgm-1-2', 'vtsm2-1-9', 'vtsm2-10-19', 'vtsm2-20-29']);
  });

  it('keeps only the disc’s own menus without a main title', () => {
    expect(menuKeys({ ...program(), mainTitle: null })).toEqual(['vmgm-1-2']);
  });
});

describe('programOnPhone', () => {
  const saved = program('{"saved":1}', 10);

  it('takes the server’s state when it answered and this phone’s was sent', () => {
    const p = programOnPhone(
      saved,
      { discState: { state: '{"phone":1}', sent: true }, resumeAt: 30 },
      program('{"server":1}', 50),
    );
    expect([p.state, p.position]).toEqual(['{"server":1}', 50]);
  });

  it('keeps this phone’s state when the server hasn’t got it yet', () => {
    const p = programOnPhone(
      saved,
      { discState: { state: '{"phone":1}', sent: false }, resumeAt: 30 },
      program('{"server":1}', 50),
    );
    expect([p.state, p.position]).toEqual(['{"phone":1}', 30]);
  });

  it('offline, takes what this phone has, else what was downloaded', () => {
    expect(programOnPhone(saved, { discState: { state: '{"phone":1}', sent: true } }, null).state).toBe('{"phone":1}');
    const p = programOnPhone(saved, {}, null);
    expect([p.state, p.position]).toEqual(['{"saved":1}', 10]);
  });
});
