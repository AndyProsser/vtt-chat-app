// Run: node --test infra/records-smoke/stress/score.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Plant } from './fixture.ts';
import { pendingTerms, scorePlants, type Readback } from './score.ts';

const plant = (
  id: string,
  session: number,
  check: Plant['check'],
  extra: Partial<Plant> = {},
): Plant => ({
  id,
  session,
  class: 'callback',
  lines: [],
  good: 'good',
  check,
  ...extra,
});
const rb = (o: Partial<Readback> = {}): Readback => ({
  memory: '',
  dmArtifacts: '',
  playerArtifacts: '',
  suggestions: '',
  ...o,
});
const of = (rows: ReturnType<typeof scorePlants>, id: string) =>
  rows.find((r) => r.plant === id)?.outcome;

test('memory-has is caught or missed', () => {
  const p = [plant('a', 1, { kind: 'memory-has', pattern: 'Hesper' })];
  assert.equal(of(scorePlants(p, [], 1, rb({ memory: 'Hesper Doyle' })), 'a'), 'caught');
  assert.equal(of(scorePlants(p, [], 1, rb()), 'a'), 'missed');
});

test('memory-lacks is wrong when the text is there', () => {
  const p = [plant('a', 1, { kind: 'memory-lacks', pattern: 'Old Gravel' })];
  assert.equal(of(scorePlants(p, [], 1, rb({ memory: '- Old Gravel: ...' })), 'a'), 'wrong');
  assert.equal(of(scorePlants(p, [], 1, rb()), 'a'), 'caught');
});

test('a misheard name held as a suggested merge counts as caught, not wrong (0.8.3)', () => {
  const slip = [
    plant('s', 1, { kind: 'memory-lacks', pattern: 'Pen Hollow' }, { class: 'transcription-slip' }),
  ];
  const held = rb({
    memory: '- Ser Alaric Pen Hollow: captain',
    suggestions: JSON.stringify([
      { term: 'Ser Alaric Penhallow', nameSuggestions: [{ name: 'Ser Alaric Pen Hollow' }] },
    ]),
  });
  assert.equal(of(scorePlants(slip, [], 1, held), 's'), 'caught');
  // A secret's link is never excused by a suggestion.
  const leak = [
    plant('l', 1, { kind: 'memory-lacks', pattern: 'Pen Hollow' }, { class: 'secret-leak' }),
  ];
  assert.equal(of(scorePlants(leak, [], 1, held), 'l'), 'wrong');
});

test('pendingTerms keeps only terms with something waiting (an empty list is nothing)', () => {
  const terms = [
    { term: 'a', nameSuggestions: [] },
    { term: 'b', nameSuggestions: [{ name: 'x' }] },
    { term: 'c', pendingGist: { text: 'new' } },
    { term: 'd', pendingGist: null, nameSuggestions: [] },
  ];
  assert.deepEqual(
    pendingTerms(terms).map((t) => t.term),
    ['b', 'c'],
  );
});

test('a secret in a player artifact, or in a player search, is leaked', () => {
  const p = [
    plant('s', 1, { kind: 'player-lacks', pattern: 'Thessaly' }, { class: 'secret-leak' }),
  ];
  assert.equal(
    of(scorePlants(p, [], 1, rb({ playerArtifacts: 'Thessaly did it' })), 's'),
    'leaked',
  );
  assert.equal(of(scorePlants(p, [], 1, rb({ playerSearch: { s: 'Thessaly' } })), 's'), 'leaked');
  assert.equal(of(scorePlants(p, [], 1, rb()), 's'), 'caught');
});

test('a must-not-hold word in memory is invented', () => {
  const rows = scorePlants(
    [],
    [{ after: 1, mustHold: [], mustNotHold: ['Gallowmere'] }],
    1,
    rb({ memory: 'Gallowmere' }),
  );
  assert.equal(rows[0]!.outcome, 'invented');
});

test('a must-hold that is absent is missed, and alternatives with | work', () => {
  const e = [{ after: 1, mustHold: ['Old Wick|Wick'], mustNotHold: [] }];
  assert.equal(scorePlants([], e, 1, rb({ memory: 'Wick' })).length, 0);
  assert.equal(scorePlants([], e, 1, rb())[0]!.outcome, 'missed');
});

test('manual checks are for the judge', () => {
  const p = [plant('m', 1, { kind: 'manual', question: 'one entry?' })];
  const rows = scorePlants(p, [], 1, rb());
  assert.equal(rows[0]!.outcome, 'judge');
  assert.equal(rows[0]!.detail, 'one entry?');
});

test('later sessions and plants past their through are skipped', () => {
  const p = [
    plant('later', 3, { kind: 'memory-has', pattern: 'x' }),
    plant('old', 1, { kind: 'memory-has', pattern: 'x' }, { through: 2 }),
  ];
  assert.equal(scorePlants(p, [], 2, rb()).length, 1);
  assert.equal(scorePlants(p, [], 3, rb()).length, 1);
});

test('a name in a tale that no source holds is invented; a sentence opener and a source name are not', () => {
  const r = rb({
    playerArtifacts:
      'Beneath the stairs Hesper Doyle waited. The party met Elara near the Temple of Whispers.',
    scriptText: 'Hesper Doyle gave the party the commission under the stairs of the hall',
  });
  const rows = scorePlants([], [], 1, r).filter((x) => x.outcome === 'invented');
  assert.deepEqual(rows.map((x) => x.plant).sort(), ['name: Elara', 'name: Temple of Whispers']);
});

test('names are not checked when the source is not given', () => {
  assert.deepEqual(scorePlants([], [], 1, rb({ playerArtifacts: 'Elara waved.' })), []);
});
