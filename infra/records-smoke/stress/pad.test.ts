// Tests for session padding. Run: node --test infra/records-smoke/stress/pad.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Event } from '../campaign-fixture.ts';
import { padSession, parseLength } from './pad.ts';

const say = (who: string, text: string): Event => ({
  kind: 'say',
  who,
  text,
  expect: 'captured',
  over: false,
  line: 1,
});
const players = ['Dani', 'Mira', 'Wes'];
const script: Event[] = [
  { kind: 'directive', name: 'start', arg: '', line: 1 },
  say('Hollis', 'The door is locked and the key is in the grey cloak.'),
  { kind: 'directive', name: 'scene', arg: 'Castle hall', line: 2 },
  say('Dani', 'I pick it up quietly.'),
  say('Hollis', 'Brother Aurelio says, he was a good man.'),
  { kind: 'directive', name: 'stop', arg: '', line: 9 },
];
const words = (es: Event[]) =>
  es.reduce((n, e) => n + (e.kind === 'directive' ? 0 : e.text.split(/\s+/).length), 0);

test('factor 1 returns the script unchanged', () => {
  assert.deepEqual(padSession(script, 1, 'Hollis', players, 7), script);
});

test('every original event survives, in its original order', () => {
  const out = padSession(script, 5, 'Hollis', players, 7);
  const kept = out.filter((e) => script.includes(e));
  assert.deepEqual(kept, script);
});

test('start stays first and stop stays last', () => {
  const out = padSession(script, 4, 'Hollis', players, 7);
  assert.equal(out[0], script[0]);
  assert.equal(out.at(-1), script.at(-1));
});

test('the padded script is about factor times as long, by words', () => {
  const big = Array.from({ length: 60 }, (_, i) =>
    say('Hollis', `line number ${i} of the original text here`),
  );
  const out = padSession([script[0]!, ...big, script.at(-1)!], 10, 'Hollis', players, 3);
  const ratio = words(out) / words(big);
  assert.ok(ratio > 8 && ratio < 12, `ratio ${ratio}`);
});

test('the same seed gives the same script, a different seed a different one', () => {
  const a = padSession(script, 6, 'Hollis', players, 1);
  assert.deepEqual(a, padSession(script, 6, 'Hollis', players, 1));
  assert.notDeepEqual(a, padSession(script, 6, 'Hollis', players, 2));
});

test('filler is spoken only by the cast and adds no names the cast lacks', () => {
  const out = padSession(script, 8, 'Hollis', players, 5);
  const allowed = new Set(['Hollis', ...players]);
  for (const e of out.filter((x) => !script.includes(x))) {
    if (e.kind === 'directive') continue;
    assert.ok(allowed.has(e.who), e.who);
    // Capitalised words mid-sentence would be names the pipeline could mistake for new ones.
    const named = e.text.replace(/(^|[.!?]\s+)[A-Z]\w*/g, '').match(/\b[A-Z][a-z]+/g) ?? [];
    for (const n of named) assert.ok(allowed.has(n), `${n} in "${e.text}"`);
  }
});

test('filler scene changes only return to scenes the session already had', () => {
  const out = padSession(script, 12, 'Hollis', players, 9);
  for (const e of out.filter((x) => !script.includes(x)))
    if (e.kind === 'directive') {
      assert.equal(e.name, 'scene');
      assert.equal(e.arg, 'Castle hall');
    }
});

test('parseLength accepts 1 to 50 and refuses the rest', () => {
  assert.equal(parseLength(undefined), 1);
  assert.equal(parseLength('10'), 10);
  assert.throws(() => parseLength('0'));
  assert.throws(() => parseLength('abc'));
  assert.throws(() => parseLength('500'));
});
