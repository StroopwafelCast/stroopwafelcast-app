import {
  add,
  ahead,
  current,
  cycleRepeat,
  emptyQueue,
  nextIndex,
  playNext,
  previousIndex,
  type Queue,
  remove,
  sameUntil,
  start,
  toggleShuffle,
} from '../queue';

const songs = ['a', 'b', 'c', 'd'];
const order = (q: Queue<string>) => q.entries.map((e) => e.track).join('');
const tracks = (list: { track: string }[]) => list.map((e) => e.track).join('');
/** Always picks the first: a shuffle with a known outcome. */
const first = () => 0;

test('starts at the chosen song, within the list', () => {
  expect(current(start(songs, 2, 'off'))?.track).toBe('c');
  expect(current(start(songs, 9, 'off'))?.track).toBe('d');
  expect(start([], 0, 'all')).toEqual(emptyQueue('all'));
});

test('shuffled: the chosen song first, every song once', () => {
  const q = start(songs, 2, 'off', true, first);
  expect(order(q)[0]).toBe('c');
  expect([...order(q)].sort().join('')).toBe('abcd');
  expect(q.index).toBe(0);
});

test('shuffle on keeps the song that plays, off goes back to the order', () => {
  const q = toggleShuffle(start(songs, 1, 'off'), first);
  expect(current(q)?.track).toBe('b');
  expect(q.index).toBe(0);
  const back = toggleShuffle({ ...q, index: 2 });
  expect(order(back)).toBe('abcd');
  expect(current(back)?.track).toBe(q.entries[2].track);
  expect(back.original).toBeNull();
});

test('next stops at the end, or goes round with repeat all', () => {
  expect(nextIndex(start(songs, 0, 'off'))).toBe(1);
  expect(nextIndex(start(songs, 3, 'off'))).toBeNull();
  expect(nextIndex(start(songs, 3, 'all'))).toBe(0);
});

test('previous restarts a song that is under way, and the first one', () => {
  const q = start(songs, 2, 'off');
  expect(previousIndex(q, 1)).toBe(1);
  expect(previousIndex(q, 10)).toBeNull();
  expect(previousIndex(start(songs, 0, 'off'), 1)).toBeNull();
});

test('play next goes behind the song that plays, also in the order shuffled away', () => {
  expect(order(playNext(start(songs, 1, 'off'), ['x', 'y']))).toBe('abxycd');
  const shuffledOne = playNext(start(songs, 1, 'off', true, first), ['x']);
  expect(order(shuffledOne).slice(0, 2)).toBe('bx');
  expect(order(toggleShuffle(shuffledOne))).toBe('abxcd');
});

test('the same song can be in twice, and one of them removed', () => {
  const q = add(start(songs, 2, 'off'), ['a']);
  const less = remove(q, q.entries[0].key);
  expect(order(less)).toBe('bcda');
  expect(current(less)?.track).toBe('c');
  expect(remove(q, q.entries[2].key)).toBe(q); // the one that plays stays
});

test('the phone gets a limited number of songs ahead, round again with repeat all', () => {
  expect(tracks(ahead(start(songs, 1, 'off'), 30))).toBe('cd');
  expect(tracks(ahead(start(songs, 0, 'off'), 2))).toBe('bc');
  expect(tracks(ahead(start(songs, 1, 'all'), 30))).toBe('cdab');
  expect(tracks(ahead(start(['a'], 0, 'all'), 30))).toBe('a');
  expect(ahead(emptyQueue<string>('all'), 30)).toEqual([]);
});

test('only what differs ahead is replaced', () => {
  expect(sameUntil([1, 2, 3], [1, 2, 4])).toBe(2);
  expect(sameUntil([1, 2], [1, 2, 3])).toBe(2);
  expect(sameUntil([], [1])).toBe(0);
});

test('repeat goes off, all, one', () => {
  const q = emptyQueue<string>();
  expect(cycleRepeat(q).repeat).toBe('all');
  expect(cycleRepeat(cycleRepeat(q)).repeat).toBe('one');
  expect(cycleRepeat(cycleRepeat(cycleRepeat(q))).repeat).toBe('off');
});
