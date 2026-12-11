import { activeCues, cueParts, parseVtt } from '../subtitles';

const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:03.500
Mind the <i>ferry</i>.

00:00:03.000 --> 00:00:05,250
Two at once
on two lines

01:00:00.000 --> 01:00:02.000
Late &amp; last
`;

describe('parseVtt', () => {
  it('reads cues, with commas and hours', () => {
    expect(parseVtt(vtt)).toEqual([
      { start: 1, end: 3.5, text: 'Mind the <i>ferry</i>.' },
      { start: 3, end: 5.25, text: 'Two at once\non two lines' },
      { start: 3600, end: 3602, text: 'Late &amp; last' },
    ]);
  });

  it('skips a last cue cut off while the file is still being made', () => {
    expect(parseVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nWhole\n\n00:00:03.000 --> 00:00:04.000\nHal')).toHaveLength(1);
  });
});

describe('activeCues', () => {
  const cues = parseVtt(vtt);
  it('finds overlapping cues and none in a gap', () => {
    expect(activeCues(cues, 3.2).map((c) => c.start)).toEqual([1, 3]);
    expect(activeCues(cues, 10)).toEqual([]);
    expect(activeCues(cues, 0.5)).toEqual([]);
  });
});

describe('cueParts', () => {
  it('keeps italics, bold and underline and drops other tags', () => {
    expect(cueParts('<v Narrator>Mind the <i>ferry</i> &amp; <b>go</b>')).toEqual([
      { text: 'Mind the ', i: false, b: false, u: false },
      { text: 'ferry', i: true, b: false, u: false },
      { text: ' & ', i: false, b: false, u: false },
      { text: 'go', i: false, b: true, u: false },
    ]);
  });
});
