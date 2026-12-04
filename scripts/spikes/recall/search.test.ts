import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rrf, hitsAt, percentile } from './search.ts';

test('rrf ranks an id found by both lists first, with the summed score', () => {
  const r = rrf([
    ['a', 'b'],
    ['b', 'c'],
  ]);
  assert.equal(r[0].id, 'b');
  assert.ok(Math.abs(r[0].score - (1 / 62 + 1 / 61)) < 1e-12);
});

test('rrf scores an id in one list only as 1/(60 + rank)', () => {
  const r = rrf([['a'], ['b', 'c']]);
  const c = r.find((x) => x.id === 'c');
  assert.ok(c && Math.abs(c.score - 1 / 62) < 1e-12);
});

test('rrf keeps first-list order on a tie', () => {
  const r = rrf([['a'], ['b']]);
  assert.deepEqual(
    r.map((x) => x.id),
    ['a', 'b'],
  );
});

test('hitsAt is true when any expected id is in the top n', () => {
  assert.equal(hitsAt(['x', 'y', 'p8'], ['p8'], 3), true);
  assert.equal(hitsAt(['x', 'y', 'z', 'p8'], ['p8'], 3), false);
});

test('percentile picks by nearest rank', () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 95), 5);
});
