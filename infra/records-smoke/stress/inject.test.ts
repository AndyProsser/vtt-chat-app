// Tests for the stage-injection SQL. Run: node --test infra/records-smoke/stress/inject.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Event } from '../campaign-fixture.ts';
import { buildStageSql, sqlText } from './inject.ts';

const say = (who: string, text: string, expect: 'captured' | 'absent' = 'captured'): Event => ({
  kind: 'say',
  who,
  text,
  expect,
  over: false,
  line: 1,
});
const type = (who: string, text: string, expect: 'captured' | 'absent' = 'captured'): Event => ({
  kind: 'type',
  who,
  text,
  expect,
  over: false,
  line: 1,
});
const dir = (name: string, arg = ''): Event => ({ kind: 'directive', name, arg, line: 1 });

let n = 0;
const base = {
  campaignId: 'c1',
  recordingId: 'r1',
  startedAt: 1_000_000,
  jobId: 'j1',
  now: 2_000_000,
  speakers: [
    { name: "O'Brien", accountId: 'a1' },
    { name: 'Dani', accountId: 'a2' },
  ],
  newId: () => `t${++n}`,
};

test('only captured lines become segments, and absent ones are never in the SQL', () => {
  const sql = buildStageSql({
    ...base,
    events: [
      dir('start'),
      say('Dani', 'one two three'),
      say('Dani', 'two spoken while paused', 'absent'),
      type('Dani', '/ooc secret aside', 'absent'),
      say("O'Brien", 'four five'),
      dir('stop'),
    ],
  });
  const seg = sql.split('INSERT INTO transcript_segments')[1]!.split(';')[0]!;
  assert.equal((seg.match(/\n\(/g) ?? []).length, 2);
  assert.ok(!sql.includes('secret aside'));
  assert.ok(!sql.includes('while paused'));
});

test('quotes survive as doubled single quotes and nothing else changes', () => {
  assert.equal(sqlText(`He said "no" -- it's done`), `'He said "no" -- it''s done'`);
  const sql = buildStageSql({
    ...base,
    events: [dir('start'), say("O'Brien", `He said "no" -- it's done`), dir('stop')],
  });
  assert.ok(sql.includes(`'O''Brien'`));
  assert.ok(sql.includes(`'He said "no" -- it''s done'`));
});

test('segment times increase per track and end after they start', () => {
  const sql = buildStageSql({
    ...base,
    events: [
      dir('start'),
      say('Dani', 'a b c d e f g h'),
      say('Dani', 'i j k'),
      say('Dani', 'l'),
      dir('stop'),
    ],
  });
  const rows = [...sql.matchAll(/\('t\d+', (\d+), (\d+), (\d+), '/g)].map((m) => ({
    seq: Number(m[1]),
    s: Number(m[2]),
    e: Number(m[3]),
  }));
  assert.equal(rows.length, 3);
  rows.forEach((r, i) => {
    assert.equal(r.seq, i);
    assert.ok(r.e > r.s);
    if (i > 0) assert.ok(r.s > rows[i - 1]!.s);
  });
});

test('an empty script still gives a recording and a job, and no segments', () => {
  const sql = buildStageSql({ ...base, events: [dir('start'), dir('stop')] });
  assert.ok(sql.includes('INSERT INTO recordings'));
  assert.ok(sql.includes(`'process-recording'`));
  assert.ok(!sql.includes('INSERT INTO transcript_segments'));
});

test('it is one transaction', () => {
  const sql = buildStageSql({ ...base, events: [dir('start'), dir('stop')] });
  assert.ok(sql.startsWith('BEGIN;'));
  assert.ok(sql.endsWith('COMMIT;'));
});

test('chat, scene, stinger and loot reach the timeline; absent chat does not', () => {
  const sql = buildStageSql({
    ...base,
    events: [
      dir('start'),
      dir('scene', 'Tavern'),
      dir('stinger', 'Combat > Draw blade'),
      dir('loot', 'Silver ring | Dani'),
      type('Dani', 'hello table'),
      type('Dani', '/w DM hush', 'absent'),
      dir('stop'),
    ],
  });
  for (const w of ["'scene'", "'sound'", "'loot'", "'chat'", 'hello table'])
    assert.ok(sql.includes(w), w);
  assert.ok(!sql.includes('hush'));
});

test('track files sit under the recordings folder, so reset can delete the recording (0.8.3)', () => {
  const sql = buildStageSql({ ...base, events: [dir('start'), say('Dani', 'hello'), dir('stop')] });
  // The worker refuses to delete a file outside RECORDINGS_DIR (/out in the Compose bundle); the files never exist,
  // which the delete tolerates.
  assert.ok(sql.includes(`'/out/stress/r1/Dani.ogg'`));
  assert.ok(!/'\/stress\//.test(sql));
});
