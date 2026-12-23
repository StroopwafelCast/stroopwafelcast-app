import { drain, fold, requestFor, type Sent, type WatchEntry } from '../watch-queue';

const entry = (itemId: string, at: number, change: WatchEntry['change'], serverId = 'srv-1'): WatchEntry => ({ serverId, itemId, at, change });

describe('fold', () => {
  it('keeps only the newest progress of an item', () => {
    let q = fold([], entry('film-1', 1000, { progress: 60, ended: false }));
    q = fold(q, entry('film-2', 2000, { progress: 30, ended: false }));
    q = fold(q, entry('film-1', 3000, { progress: 120, ended: false }));
    expect(q.map((e) => [e.itemId, e.at])).toEqual([
      ['film-2', 2000],
      ['film-1', 3000],
    ]);
  });

  it('keeps a mark before later progress, and a mark replaces everything before it', () => {
    let q = fold([], entry('film-1', 1000, { progress: 60, ended: false }));
    q = fold(q, entry('film-1', 2000, { played: false }));
    q = fold(q, entry('film-1', 3000, { progress: 90, ended: false }));
    q = fold(q, entry('film-1', 4000, { progress: 95, ended: false }));
    expect(q.map((e) => e.change)).toEqual([{ played: false }, { progress: 95, ended: false }]);

    q = fold(q, entry('film-1', 5000, { played: true }));
    expect(q.map((e) => e.change)).toEqual([{ played: true }]);
  });

  it('keeps servers apart', () => {
    let q = fold([], entry('film-1', 1000, { progress: 60, ended: false }, 'srv-1'));
    q = fold(q, entry('film-1', 2000, { progress: 10, ended: false }, 'srv-2'));
    expect(q).toHaveLength(2);
  });
});

describe('requestFor', () => {
  it('says how long ago, to a tenth of a second', () => {
    expect(requestFor(entry('film-1', 10_000, { progress: 2.5, ended: false }), 100_049, true)).toEqual({
      path: '/api/playback/progress',
      body: { itemId: 'film-1', positionTicks: 25_000_000, ended: false, secondsAgo: 90 },
    });
    expect(requestFor(entry('ep-7', 10_000, { played: true }), 12_340, true)).toEqual({
      path: '/api/items/{id}/user-data',
      id: 'ep-7',
      body: { played: true, isFavorite: null, secondsAgo: 2.3 },
    });
  });

  it('leaves the age out for a server without watch-sync, and never says the future', () => {
    expect(requestFor(entry('film-1', 10_000, { progress: 1, ended: true }), 99_000, false).body).not.toHaveProperty('secondsAgo');
    expect(requestFor(entry('film-1', 10_000, { played: false }), 5_000, true).body).toMatchObject({ secondsAgo: 0 });
  });
});

describe('drain', () => {
  const q = [
    entry('film-1', 1, { progress: 60, ended: false }),
    entry('film-2', 2, { played: true }),
    entry('film-9', 3, { played: true }, 'srv-2'),
    entry('film-3', 4, { progress: 5, ended: false }),
  ];

  it('sends in order and drops what the server answered, refused too', async () => {
    const order: string[] = [];
    const { left, answered } = await drain(q, 'srv-1', async (e): Promise<Sent> => {
      order.push(e.itemId);
      return e.itemId === 'film-2' ? 'refused' : 'ok';
    });
    expect(order).toEqual(['film-1', 'film-2', 'film-3']);
    expect(left.map((e) => e.itemId)).toEqual(['film-9']); // another server's
    expect(answered).toEqual(['film-1', 'film-2', 'film-3']);
  });

  it('stops at the first that gets no answer and keeps it and the rest', async () => {
    const order: string[] = [];
    const { left, answered } = await drain(q, 'srv-1', async (e): Promise<Sent> => {
      order.push(e.itemId);
      return e.itemId === 'film-2' ? 'offline' : 'ok';
    });
    expect(order).toEqual(['film-1', 'film-2']);
    expect(left.map((e) => e.itemId)).toEqual(['film-2', 'film-9', 'film-3']);
    expect(answered).toEqual(['film-1']);
  });
});
