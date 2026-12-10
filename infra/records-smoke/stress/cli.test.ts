// Run: node --test infra/records-smoke/stress/cli.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stageGate } from './state.ts';

const loaded = (...ns: number[]) => ({
  stagesLoaded: ns.map((n) => ({ n, recordingId: `r${n}`, jobId: `j${n}` })),
});

test('a stage cannot be loaded twice', () => {
  const g = stageGate(loaded(1, 2, 3), 3, 'processed');
  assert.equal(g.ok, false);
});

test('a stage waits for the one before to be processed, and says why', () => {
  for (const status of ['processing', 'failed', 'stopped']) {
    const g = stageGate(loaded(1, 2), 3, status, 'running');
    assert.equal(g.ok, false);
    if (!g.ok) assert.match(g.why, new RegExp(status));
  }
});

test('a stage cannot skip ahead', () => {
  const g = stageGate(loaded(1), 3, undefined);
  assert.equal(g.ok, false);
});

test('stage 1 loads on an empty state, stage 3 after a processed 2', () => {
  assert.deepEqual(stageGate(loaded(), 1, undefined), { ok: true });
  assert.deepEqual(stageGate(loaded(1, 2), 3, 'processed'), { ok: true });
});
