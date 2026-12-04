import { test } from 'node:test';
import assert from 'node:assert/strict';
import { truncateNormalise } from './embed.ts';

test('truncateNormalise keeps the first dims and rescales to unit length', () => {
  const v = truncateNormalise([3, 4, 12], 2);
  assert.ok(Math.abs(v[0] - 0.6) < 1e-12 && Math.abs(v[1] - 0.8) < 1e-12);
});

test('a random 768-vector truncated to 256 has length 1', () => {
  const r = Array.from({ length: 768 }, () => Math.random() - 0.5);
  const v = truncateNormalise(r, 256);
  assert.equal(v.length, 256);
  assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-6);
});

test('perturb returns a unit vector close to, but not equal to, the input', async () => {
  const { perturb } = await import('./embed.ts');
  const base = truncateNormalise(
    Array.from({ length: 768 }, () => Math.random() - 0.5),
    768,
  );
  const p = perturb(base, 0.02);
  assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-6);
  const cos = p.reduce((s, x, i) => s + x * base[i], 0);
  assert.ok(cos > 0.8 && cos < 0.99, `cos ${cos}`);
});
