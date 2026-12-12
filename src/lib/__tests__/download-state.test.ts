import { afterJob, afterTransfer, describe as describeDownload, type Download, episodeOrder, retried } from '../download-state';

const download = (extra: Partial<Download> = {}): Download => ({
  key: 'srv-1:item-1',
  serverId: 'srv-1',
  itemId: 'item-1',
  fileId: 'file-1',
  kind: 'Movie',
  title: 'The Paper Lantern',
  duration: 5400,
  quality: '720',
  plan: { kind: 'convert', height: 720, aacTracks: [] },
  state: 'queued',
  progress: 0,
  addedAt: 1,
  ...extra,
});

const status = (state: 'Queued' | 'Converting' | 'Ready' | 'Failed', extra = {}) => ({
  id: 'job-1',
  state,
  progress: 0,
  bytes: null,
  message: null,
  ...extra,
});

const transfer = (status: 'pending' | 'running' | 'paused' | 'done' | 'failed', extra = {}) => ({
  id: 7,
  status,
  bytes: 0,
  total: -1,
  reason: 0,
  ...extra,
});

describe('a server conversion', () => {
  it('waits in the server’s queue, converts, then is ready to fetch', () => {
    expect(afterJob(download(), status('Queued'))).toMatchObject({ state: 'preparing', job: 'job-1', waiting: 'server' });
    const converting = afterJob(download(), status('Converting', { progress: 0.42 }));
    expect(converting).toMatchObject({ state: 'preparing', progress: 0.42, waiting: null });
    expect(describeDownload(converting)).toBe('Preparing on the server · 42%');
    expect(afterJob(download(), status('Ready', { progress: 1, bytes: 900_000_000 }))).toMatchObject({ state: 'ready', total: 900_000_000 });
  });

  it('is asked for again when the server lost it, and says why it failed', () => {
    expect(afterJob(download({ state: 'preparing', job: 'job-1' }), null)).toMatchObject({ state: 'queued', job: null });
    expect(afterJob(download(), status('Failed', { message: 'ffmpeg couldn’t convert this file: x' }))).toMatchObject({
      state: 'failed',
      message: 'ffmpeg couldn’t convert this file: x',
    });
  });

  it('keeps asking about a state it doesn’t know', () => {
    const d = download({ state: 'preparing' });
    expect(afterJob(d, { ...status('Queued'), state: 'Paused' as never })).toBe(d);
  });
});

describe('the transfer', () => {
  it('shows bytes while running and finishes when done', () => {
    const running = afterTransfer(download({ state: 'downloading' }), transfer('running', { bytes: 300_000_000, total: 1_200_000_000 }), false);
    expect(running).toMatchObject({ state: 'downloading', progress: 0.25 });
    expect(describeDownload(running)).toBe('300 MB of 1.2 GB');
    expect(afterTransfer(running, transfer('done', { bytes: 1_200_000_000, total: 1_200_000_000 }), false).state).toBe('finishing');
  });

  it('waits for Wi-Fi unless mobile data is allowed', () => {
    expect(describeDownload(afterTransfer(download(), transfer('pending'), false))).toBe('Waiting for Wi-Fi');
    expect(describeDownload(afterTransfer(download(), transfer('paused', { reason: 2 }), true))).toBe('Waiting for a connection');
  });

  it('fails with a reason, or when the phone stopped it', () => {
    expect(afterTransfer(download(), transfer('failed', { reason: 1006 }), false)).toMatchObject({
      state: 'failed',
      message: 'Not enough space on this phone.',
    });
    expect(afterTransfer(download(), transfer('failed', { reason: 404 }), false).message).toBe('The server no longer has this file.');
    expect(afterTransfer(download(), undefined, false)).toMatchObject({ state: 'failed', message: 'The download was stopped.' });
  });

  it('starts over on Retry', () => {
    expect(retried(download({ state: 'failed', job: 'job-1', transfer: 7, message: 'x' }))).toMatchObject({
      state: 'queued',
      job: null,
      transfer: null,
      message: null,
    });
  });
});

it('orders episodes by season, then episode', () => {
  const list = [
    download({ seasonNumber: 2, episodeNumber: 1 }),
    download({ seasonNumber: 1, episodeNumber: 3 }),
    download({ seasonNumber: 1, episodeNumber: 1 }),
  ].sort(episodeOrder);
  expect(list.map((d) => `${d.seasonNumber}.${d.episodeNumber}`)).toEqual(['1.1', '1.3', '2.1']);
});
