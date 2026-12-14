import { BUDGET, FIRST_BYTES, LONG_ENOUGH, MAX_BYTES, measureSpeed, nextSize, type SpeedFetch, speedText, testDone } from '../speed-test';

const Mbps = 1_000_000;
const KB = 1024;
const MB = 1024 * 1024;

/**
 * A connection of `bps` with a clock that moves as the bytes arrive: each request waits `latency` ms for its first
 * byte, then hands the body over in `chunk`-sized pieces at the link's speed.
 */
function link({
  bps,
  chunk = 64 * KB,
  latency = 20,
  answer,
}: {
  bps: number;
  chunk?: number;
  latency?: number;
  answer?: () => Promise<{ ok: boolean; body: null }>;
}) {
  let clock = 0;
  const sizes: number[] = [];
  const fetch: SpeedFetch = async (path, signal) => {
    const bytes = Number(/bytes=(\d+)/.exec(path)![1]);
    sizes.push(bytes);
    if (answer) return answer();
    clock += latency;
    let sent = 0;
    return {
      ok: true,
      body: {
        getReader: () => ({
          read: async () => {
            if (signal.aborted) throw new Error('Aborted');
            if (sent >= bytes) return { done: true };
            const n = Math.min(chunk, bytes - sent);
            clock += ((n * 8) / bps) * 1000;
            sent += n;
            return { done: false, value: new Uint8Array(n) };
          },
          cancel: async () => undefined,
        }),
      },
    };
  };
  return { fetch, now: () => clock, sizes, elapsed: () => clock };
}

describe('nextSize', () => {
  it('aims at 0.4 s at the speed measured so far', () => {
    expect(nextSize(512 * KB, 40 * Mbps)).toBe(2_000_000);
  });

  it('grows at least ×2 and at most ×8, and never past the largest', () => {
    expect(nextSize(512 * KB, 1 * Mbps)).toBe(1 * MB);
    expect(nextSize(512 * KB, 1000 * Mbps)).toBe(4 * MB);
    expect(nextSize(4 * MB, 1000 * Mbps)).toBe(MAX_BYTES);
  });
});

describe('testDone', () => {
  it('is done once the speed covers what is needed, after a download long enough to trust, or the largest', () => {
    expect(testDone({ bytes: FIRST_BYTES, bps: 20 * Mbps, seconds: 0.05, need: 15 * Mbps })).toBe(true);
    expect(testDone({ bytes: FIRST_BYTES, bps: 10 * Mbps, seconds: 0.05, need: 15 * Mbps })).toBe(false);
    expect(testDone({ bytes: FIRST_BYTES, bps: 10 * Mbps, seconds: LONG_ENOUGH, need: Infinity })).toBe(true);
    expect(testDone({ bytes: MAX_BYTES, bps: 1000 * Mbps, seconds: 0.13, need: Infinity })).toBe(true);
  });
});

describe('measureSpeed', () => {
  it('is done after one small download when the connection covers what is needed', async () => {
    const net = link({ bps: 100 * Mbps });
    expect(await measureSpeed({ need: 15 * Mbps, ...net })).toBeCloseTo(100 * Mbps, -5);
    expect(net.sizes).toEqual([FIRST_BYTES]);
  });

  it('measures a slow connection with its first download', async () => {
    const net = link({ bps: 3 * Mbps });
    expect(await measureSpeed({ need: 15 * Mbps, ...net })).toBeCloseTo(3 * Mbps, -4);
    expect(net.sizes).toEqual([FIRST_BYTES]);
    expect(net.elapsed()).toBeLessThan(BUDGET);
  });

  it('grows the downloads until one takes long enough, up to the largest', async () => {
    const fast = link({ bps: 100 * Mbps });
    expect(await measureSpeed({ need: Infinity, ...fast })).toBeCloseTo(100 * Mbps, -5);
    expect(fast.sizes).toEqual([FIRST_BYTES, 4 * MB]);
    const faster = link({ bps: 1000 * Mbps });
    expect(await measureSpeed({ need: Infinity, ...faster })).toBeCloseTo(1000 * Mbps, -6);
    expect(faster.sizes).toEqual([FIRST_BYTES, 4 * MB, MAX_BYTES]);
  });

  it('takes a download that came in one piece as a reason to download more, not as a speed', async () => {
    const net = link({ bps: 200 * Mbps, chunk: 4 * MB });
    expect(await measureSpeed({ need: 15 * Mbps, ...net })).toBeCloseTo(200 * Mbps, -6);
    expect(net.sizes).toEqual([FIRST_BYTES, 4 * MB, MAX_BYTES]);
  });

  it('ends with the speed so far when the budget runs out on a slow connection', async () => {
    const net = link({ bps: 1 * Mbps });
    expect(await measureSpeed({ need: 15 * Mbps, ...net })).toBeCloseTo(1 * Mbps, -4);
    expect(net.elapsed()).toBeLessThan(BUDGET + 600);
  });

  it('says nothing when the server refuses, the network fails or the player leaves', async () => {
    const refused = link({ bps: 50 * Mbps, answer: async () => ({ ok: false, body: null }) });
    expect(await measureSpeed({ need: 15 * Mbps, ...refused })).toBeNull();
    const broken = link({ bps: 50 * Mbps, answer: () => Promise.reject(new TypeError('Network request failed')) });
    expect(await measureSpeed({ need: 15 * Mbps, ...broken })).toBeNull();
    const leaving = new AbortController();
    leaving.abort();
    const net = link({ bps: 50 * Mbps });
    expect(await measureSpeed({ need: 15 * Mbps, signal: leaving.signal, ...net })).toBeNull();
    expect(net.sizes).toEqual([]);
  });
});

it('says a speed briefly', () => {
  expect(speedText(23_400_000)).toBe('23 Mbps');
  expect(speedText(2_940_000)).toBe('2.9 Mbps');
  expect(speedText(750_000)).toBe('750 kbps');
});
