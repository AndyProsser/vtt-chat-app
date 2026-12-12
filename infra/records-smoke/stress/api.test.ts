// Run: node --test infra/records-smoke/stress/api.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { accountListed, characterBody } from './api.ts';
import { EXAMPLE_DIR, loadStress } from './fixture.ts';

const list = [
  '  accounts  3 accounts',
  '',
  '  role   email                     name    signs in with  joined',
  '  admin  andy@example.com          Andy    password       2026-11-01',
  '  user   stress-mira@example.com   Mira    password       2026-12-10',
].join('\n');

test('an address that is only the tail of a listed one is not listed', () => {
  assert.equal(accountListed(list, 'a@example.com'), false);
  assert.equal(accountListed(list, 'mira@example.com'), false);
});

test('a listed address is found, whatever its case', () => {
  assert.equal(accountListed(list, 'stress-mira@example.com'), true);
  assert.equal(accountListed(list, 'Andy@Example.com'), true);
});

test('the example fixture sets up with no character and no storyteller', async () => {
  const stress = await loadStress(EXAMPLE_DIR);
  assert.equal(stress.campaign.storyteller, undefined);
  for (const p of stress.campaign.cast.players) assert.equal(characterBody(p), undefined);
});

test('a player with a character sits down with it, level 4 when the fixture gives none', () => {
  assert.deepEqual(
    characterBody({
      name: 'Dani',
      email: 'b@example.com',
      character: { name: 'Wes', class: 'Rogue', race: 'Halfling' },
    }),
    { name: 'Wes', className: 'Rogue', race: 'Halfling', level: 4 },
  );
});
