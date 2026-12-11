import type { components } from '@/api/schema';
import { choiceOf, startSubtitle, trackFor } from '../subtitle-choice';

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
