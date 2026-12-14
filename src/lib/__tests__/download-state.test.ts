import type { Transfer } from '../../../modules/downloads';
import {
  afterJob,
  afterTransfer,
  describe as describeDownload,
  describeLeft,
  type Download,
  episodeOrder,
  retried,
  secondsLeft,
  upgraded,
} from '../download-state';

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
  attempt: state === 'Queued' ? null : 'a1b2c3d4e5f6',
  version: 'file-1-v1',
  ...extra,
});

const transfer = (status: Transfer['status'], extra: Partial<Transfer> = {}): Transfer => ({
  key: 'srv-1:item-1',
  status,
  waiting: null,
  metered: false,
  bytes: 0,
  total: -1,
  seconds: 0,
  path: null,
  code: null,
  error: null,
  ...extra,
});

describe('a server conversion', () => {
  it('is fetched as soon as the server has it, waiting in its queue first', () => {
    expect(afterJob(download(), status('Queued'))).toMatchObject({ state: 'downloading', job: 'job-1', waiting: 'server', version: 'file-1-v1' });
    expect(afterJob(download(), status('Converting', { progress: 0.42 }))).toMatchObject({ state: 'downloading', waiting: null });
    expect(describeDownload(afterJob(download(), status('Queued')))).toBe('Waiting for the server');
  });

  it('says why it failed', () => {
    expect(afterJob(download(), status('Failed', { message: 'ffmpeg couldn’t convert this file: x' }))).toMatchObject({
      state: 'failed',
      message: 'ffmpeg couldn’t convert this file: x',
    });
  });
});

describe('the transfer', () => {
  const converting = download({ state: 'downloading', job: 'job-1' });

  it('is one bar: minutes of the film on the phone, while the server still converts it', () => {
    const running = afterTransfer(converting, transfer('running', { seconds: 1350, bytes: 300_000_000 }));
    expect(running).toMatchObject({ state: 'downloading', progress: 0.25, bytes: 300_000_000 });
    expect(describeDownload(running)).toBe('25%');
    expect(describeDownload({ ...running, left: 400 })).toBe('25% · about 7 min left');
  });

  it('is its bytes for a file as it is', () => {
    const file = download({ state: 'downloading', plan: { kind: 'file' } });
    expect(afterTransfer(file, transfer('running', { bytes: 300_000_000, total: 1_200_000_000 }))).toMatchObject({ progress: 0.25, total: 1_200_000_000 });
  });

  it('finishes with the file in place', () => {
    expect(afterTransfer(converting, transfer('done', { seconds: 5400, path: '/phone/x.mp4', total: 900 }))).toMatchObject({
      state: 'finishing',
      progress: 1,
      path: '/phone/x.mp4',
      total: 900,
    });
  });

  it('fails when the server’s copy ends before the film does', () => {
    expect(afterTransfer(converting, transfer('done', { seconds: 1200, path: '/phone/x.mp4' }))).toMatchObject({
      state: 'failed',
      message: 'The server’s copy ended early.',
    });
    expect(afterTransfer(converting, transfer('done', { seconds: 5395, path: '/phone/x.mp4' })).state).toBe('finishing');
  });

  it('says what it waits for', () => {
    expect(describeDownload(afterTransfer(converting, transfer('waiting', { waiting: 'wifi' })))).toBe('Waiting for Wi-Fi');
    expect(describeDownload(afterTransfer(converting, transfer('running', { waiting: 'network' })))).toBe('Waiting for a connection');
    expect(describeDownload(afterTransfer(converting, transfer('waiting', { waiting: 'server' })))).toBe('Waiting for the server');
  });

  it('asks the server again for a conversion it lost, and fails with a reason otherwise', () => {
    expect(afterTransfer(converting, transfer('failed', { code: 'gone' }))).toMatchObject({ state: 'queued', job: null });
    const file = download({ state: 'downloading', plan: { kind: 'file' } });
    expect(afterTransfer(file, transfer('failed', { code: 'gone' }))).toMatchObject({ state: 'failed', message: 'The server no longer has this file.' });
    expect(afterTransfer(converting, transfer('failed', { code: 'space' })).message).toBe('Not enough space on this phone.');
    expect(afterTransfer(converting, transfer('failed', { code: 'auth' })).message).toBe('The server refused it. Sign in again.');
    expect(afterTransfer(converting, transfer('failed', { code: 'failed', error: 'HTTP 500' })).message).toBe('The download stopped: HTTP 500');
  });

  it('starts again when the downloader lost it', () => {
    expect(afterTransfer(converting, undefined)).toMatchObject({ state: 'queued' });
  });

  it('starts over on Retry', () => {
    expect(retried(download({ state: 'failed', job: 'job-1', message: 'x', left: 5 }))).toMatchObject({
      state: 'queued',
      job: null,
      message: null,
      left: null,
    });
  });
});

describe('the time left', () => {
  it('comes from the last minute’s pace once there are 10 s of it', () => {
    expect(secondsLeft([{ at: 0, progress: 0.1 }, { at: 5_000, progress: 0.12 }], 5_000)).toBeNull();
    // 10 % in 20 s: the remaining 70 % in 140 s.
    expect(secondsLeft([{ at: 0, progress: 0.2 }, { at: 20_000, progress: 0.3 }], 20_000)).toBeCloseTo(140);
    // Older than a minute doesn't count.
    expect(secondsLeft([{ at: 0, progress: 0 }, { at: 70_000, progress: 0.5 }, { at: 90_000, progress: 0.6 }], 90_000)).toBeCloseTo(80);
    expect(secondsLeft([{ at: 0, progress: 0.3 }, { at: 30_000, progress: 0.3 }], 30_000)).toBeNull(); // not moving
  });

  it('reads plainly', () => {
    expect(describeLeft(30)).toBe('under a minute left');
    expect(describeLeft(400)).toBe('about 7 min left');
    expect(describeLeft(3600)).toBe('about 1 h left');
    expect(describeLeft(4800)).toBe('about 1 h 20 min left');
  });
});

describe('downloads from the earlier app', () => {
  it('start over when they waited on the server or in Android’s DownloadManager', () => {
    expect(upgraded(download({ state: 'preparing', job: 'job-1' }))).toMatchObject({ state: 'queued', job: null });
    expect(upgraded(download({ state: 'ready', job: 'job-1' }))).toMatchObject({ state: 'queued' });
    expect(upgraded(download({ state: 'downloading', transfer: 7, bytes: 5 }))).toMatchObject({ state: 'queued', transfer: null, bytes: null });
    expect(upgraded(download({ state: 'finishing' }))).toMatchObject({ state: 'queued' });
    expect(describeDownload(download({ state: 'preparing' }))).toBe('Queued');
  });

  it('keep what finished', () => {
    const done = download({ state: 'done', path: '/phone/x.mp4', total: 900_000_000 });
    expect(upgraded(done)).toBe(done);
    const moving = download({ state: 'finishing', path: '/phone/x.mp4' });
    expect(upgraded(moving)).toBe(moving);
  });
});

it('says when the server has a newer version', () => {
  expect(describeDownload(download({ state: 'done', total: 900_000_000, outdated: true }))).toBe('Newer version on the server');
  expect(describeDownload(download({ state: 'done', total: 900_000_000 }))).toBe('900 MB');
});

it('orders episodes by season, then episode', () => {
  const list = [
    download({ seasonNumber: 2, episodeNumber: 1 }),
    download({ seasonNumber: 1, episodeNumber: 3 }),
    download({ seasonNumber: 1, episodeNumber: 1 }),
  ].sort(episodeOrder);
  expect(list.map((d) => `${d.seasonNumber}.${d.episodeNumber}`)).toEqual(['1.1', '1.3', '2.1']);
});
