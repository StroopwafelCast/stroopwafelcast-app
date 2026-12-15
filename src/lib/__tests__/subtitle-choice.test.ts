import type { components } from '@/api/schema';
import { choiceOf, discSubtitleStart, startSubtitle, trackFor } from '../subtitle-choice';

type Track = components['schemas']['PlaybackSubtitle'];

const track = (key: string, language: string | null, extra: Partial<Track> = {}): Track => ({
  key,
  text: true,
  external: false,
  language,
  label: language ?? 'Unknown',
  forced: false,
  isDefault: false,
  burnable: false,
  discStream: null,
  pictures: false,
  ...extra,
});

const tracks = [
  track('e2', 'nl'),
  track('e3', 'en', { forced: true, label: 'English (forced)' }),
  track('e4', 'en'),
  track('e5', 'de', { text: false, burnable: true }),
];

describe('trackFor', () => {
  it('finds the show’s choice by language, label and forced', () => {
    expect(trackFor(tracks, choiceOf(tracks[2]))?.key).toBe('e4');
    expect(trackFor(tracks, choiceOf(tracks[1]))?.key).toBe('e3');
    expect(trackFor(tracks, choiceOf(undefined))).toBeUndefined();
    expect(trackFor(tracks, { off: false, language: 'de', label: 'other', forced: false })?.key).toBe('e5');
  });
});

describe('startSubtitle', () => {
  it('starts with the show’s choice, then a forced track, then the phone’s language', () => {
    expect(startSubtitle(tracks, choiceOf(tracks[0]), 'off', 'en')?.key).toBe('e2');
    expect(startSubtitle(tracks, null, 'off', 'en')?.key).toBe('e3');
    expect(startSubtitle(tracks, null, 'nl', 'fr')?.key).toBe('e2');
    expect(startSubtitle(tracks, choiceOf(undefined), 'nl', 'fr')).toBeUndefined();
    expect(startSubtitle(tracks, null, 'off', 'fr')).toBeUndefined();
  });
});

describe('discSubtitleStart', () => {
  const disc = [track('d0', 'en', { text: false, discStream: 0 }), track('d1', 'nl', { text: false, discStream: 1 })];

  it('takes the disc’s choice when it’s on, else this phone’s language', () => {
    expect(discSubtitleStart(disc, { stream: 1, shown: true }, 'en', 'en')).toEqual({ stream: 1, forcedOnly: false });
    expect(discSubtitleStart(disc, { stream: 1, shown: false }, 'en', 'en')).toEqual({ stream: 0, forcedOnly: false });
  });

  it('shows only the forced lines when they’re off: the disc’s stream, else the audio’s language, else the first', () => {
    expect(discSubtitleStart(disc, { stream: 1, shown: false }, 'off', 'en')).toEqual({ stream: 1, forcedOnly: true });
    expect(discSubtitleStart(disc, null, 'off', 'nl')).toEqual({ stream: 1, forcedOnly: true });
    expect(discSubtitleStart(disc, null, 'fr', 'de')).toEqual({ stream: 0, forcedOnly: true });
  });

  it('has nothing for a title without the disc’s subtitles', () => {
    expect(discSubtitleStart(tracks, null, 'en', 'en')).toBeNull();
  });
});

describe('picture subtitles the app draws', () => {
  const pgs = track('e6', 'nl', { text: false, burnable: true, pictures: true });
  const forced = track('e7', 'en', { text: false, burnable: true, pictures: true, forced: true, label: 'English (forced)' });

  it('start by themselves after text, only when the server sends them as pictures', () => {
    expect(startSubtitle([pgs], null, 'nl', 'en', true)?.key).toBe('e6');
    expect(startSubtitle([pgs, track('e2', 'nl')], null, 'nl', 'en', true)?.key).toBe('e2');
    expect(startSubtitle([pgs], null, 'nl', 'en', false)).toBeUndefined();
  });

  it('take a forced picture track, which costs no transcode now', () => {
    expect(startSubtitle([forced], null, 'off', 'en', true)?.key).toBe('e7');
    expect(trackFor([forced], choiceOf(forced), true)?.key).toBe('e7');
    expect(trackFor([forced], choiceOf(forced), false)).toBeUndefined();
  });
});
