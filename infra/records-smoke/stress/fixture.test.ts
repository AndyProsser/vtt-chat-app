import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkStress, EXAMPLE_DIR, loadStress, type Stress } from './fixture.ts';

const base = async (): Promise<Stress> => structuredClone(await loadStress(EXAMPLE_DIR));
const errorsOf = async (edit: (s: Stress) => void) => {
  const s = await base();
  edit(s);
  return checkStress(s).errors;
};

test('the example fixture is clean', async () => {
  assert.deepEqual(checkStress(await base()).errors, []);
});

test('a plant whose text is not in the script fails, naming the plant', async () => {
  const e = await errorsOf((s) => (s.plants[0]!.lines = ['not in the script']));
  assert.ok(e.some((m) => m.includes('x1') && m.includes('not in session-1')));
});

test('a plant naming an unknown session fails', async () => {
  const e = await errorsOf((s) => (s.plants[0]!.session = 9));
  assert.ok(e.some((m) => m.includes('x1') && m.includes('session 9')));
});

test('a DM canary said at the table fails', async () => {
  const e = await errorsOf((s) => s.scripts.set(1, `${s.scripts.get(1)}\nHollis: Gallowmere.`));
  assert.ok(e.some((m) => m.includes('Gallowmere')));
});

test('a bad regex fails, naming the plant', async () => {
  const e = await errorsOf((s) => (s.plants[0]!.check = { kind: 'memory-has', pattern: '(' }));
  assert.ok(e.some((m) => m.includes('x1') && m.includes('regex')));
});

test('a canary on a recorded line fails', async () => {
  const e = await errorsOf((s) =>
    s.scripts.set(1, s.scripts.get(1)!.replace('counts coins', 'bluebottle')),
  );
  assert.ok(e.some((m) => m.includes('bluebottle')));
});

test('a script problem from the parser surfaces', async () => {
  const e = await errorsOf((s) => s.scripts.set(1, 'Nobody: hello\n'));
  assert.ok(e.length > 0);
});
