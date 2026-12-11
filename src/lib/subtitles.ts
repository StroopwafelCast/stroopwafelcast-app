/** A cue in file time (seconds). Text keeps <i>, <b>, <u>; everything else is plain text. */
export type Cue = { start: number; end: number; text: string };

const TIMING = /^((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

function seconds(value: string) {
  return value
    .replace(',', '.')
    .split(':')
    .map(Number)
    .reduce((total, part) => total * 60 + part, 0);
}

/**
 * Parses the WebVTT the server gives (its own SRT conversion and ffmpeg's), as the web player does. A cue cut off at the
 * end of a file that's still being extracted is skipped until the next fetch.
 */
export function parseVtt(vtt: string): Cue[] {
  const blocks = vtt.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const cues: Cue[] = [];
  blocks.forEach((block, i) => {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => TIMING.test(l));
    if (at < 0) return;
    const match = TIMING.exec(lines[at])!;
    const text = lines
      .slice(at + 1)
      .join('\n')
      .trim();
    // The last block of an unfinished file may be incomplete.
    if (!text || (i === blocks.length - 1 && !vtt.endsWith('\n'))) return;
    cues.push({ start: seconds(match[1]), end: seconds(match[2]), text });
  });
  return cues.sort((a, b) => a.start - b.start);
}

/** The cues showing at time t (sorted by start; overlapping cues all show). */
export function activeCues(cues: Cue[], t: number): Cue[] {
  let lo = 0;
  let hi = cues.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) {
      last = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const result: Cue[] = [];
  for (let i = last; i >= 0 && i > last - 20; i--) if (cues[i].end > t) result.unshift(cues[i]);
  return result;
}

export type CuePart = { text: string; i?: boolean; b?: boolean; u?: boolean };

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
  '&quot;': '"',
  '&#39;': "'",
  '&lrm;': '',
  '&rlm;': '',
};

/** Splits cue text into styled runs; tags other than i/b/u (voice, class, ruby) are dropped. */
export function cueParts(text: string): CuePart[] {
  const parts: CuePart[] = [];
  const state = { i: false, b: false, u: false };
  for (const token of text.split(/(<\/?[^>]+>)/)) {
    const tag = /^<(\/?)([a-z]+)[^>]*>$/i.exec(token);
    if (tag) {
      const name = tag[2].toLowerCase();
      if (name === 'i' || name === 'b' || name === 'u') state[name] = tag[1] !== '/';
      continue;
    }
    if (!token) continue;
    parts.push({ text: token.replace(/&[a-z#0-9]+;/gi, (e) => ENTITIES[e.toLowerCase()] ?? e), ...state });
  }
  return parts;
}
