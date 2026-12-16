/**
 * A DM's jumble, end to end through the build with a scripted model. The answers in `answers.json` are what a small
 * model plausibly says, inventions included, so this pins what the build does with them: it is not a measure of any
 * model (that is run by hand and recorded in docs/BUILD-STATUS.md).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { createLoreBuildHandler } from '../../../src/lib/lore/buildJob.js';
import { MemoryLoreBuildStore } from '../../../src/lib/lore/store.js';
import type { Job } from '../../../src/types/index.js';

const read = (name: string): string =>
  readFileSync(new URL(`../../fixtures/lore/jumble/${name}`, import.meta.url), 'utf8');
const key = JSON.parse(read('answer-key.json')) as {
  facts: string[];
  contradictions: string[];
  handouts: { title: string }[];
  loot: string[];
  mustNotInvent: string[];
};
const answers = JSON.parse(read('answers.json')) as Record<string, string>;
const names = Object.keys(answers);

async function build() {
  const store = new MemoryLoreBuildStore();
  for (const name of names)
    store.sources.set(name, {
      id: name,
      title: name,
      text: read(`${name}.md`),
      contentHash: `h-${name}`,
      builtHash: null,
    });
  store.build = { status: 'queued', done: 0, total: 0 };
  const handler = createLoreBuildHandler({
    store,
    ask: async () => async (prompt) => {
      const name = names.find((n) => prompt.includes(`Material, from "${n}"`));
      return name ? answers[name]! : 'NONE';
    },
  });
  await handler.run({ id: 'j', kind: 'lore-build', campaignId: 'c1' } as unknown as Job);
  return store;
}

describe('the jumble', () => {
  it('has in it what the key says it has', () => {
    const all = names.map((n) => read(`${n}.md`)).join('\n');
    expect(key.facts.length).toBeGreaterThanOrEqual(20);
    expect(key.facts.filter((f) => !all.includes(f))).toEqual([]);
    expect(key.loot.filter((l) => !all.includes(l))).toEqual([]);
    expect(key.mustNotInvent.filter((m) => all.includes(m))).toEqual([]);
    expect(key.contradictions).toHaveLength(3);
  });

  it('lets nothing invented into the memory, the loot or a handout', async () => {
    const store = await build();
    const bodies = store.items.map((i) => i.body);
    const guarded = JSON.stringify([
      store.entries,
      bodies.filter((b) => b.kind === 'loot' || b.kind === 'handout'),
    ]);
    expect(key.mustNotInvent.filter((m) => guarded.includes(m))).toEqual([]);
  });

  it('asks the DM about a name that is not in the material', async () => {
    const store = await build();
    const asked = store.items.flatMap((i) => (i.body.kind === 'memory' ? [i.body.name] : []));
    expect(asked).toEqual(expect.arrayContaining(['Captain Morrow', 'The Drowned King']));
  });

  it('prepares the loot list and cuts both handouts out word for word', async () => {
    const bodies = (await build()).items.map((i) => i.body);
    expect(bodies.flatMap((b) => (b.kind === 'loot' ? [b.name] : []))).toEqual(key.loot);
    const handouts = bodies.flatMap((b) => (b.kind === 'handout' ? [b] : []));
    expect(handouts.map((h) => h.title)).toEqual(key.handouts.map((h) => h.title));
    for (const h of handouts) expect(read('04-letter.md')).toContain(h.body);
  });

  it('gives every card sources that exist', async () => {
    const store = await build();
    expect(store.items.length).toBeGreaterThan(0);
    for (const item of store.items) {
      expect(item.sourceIds.length).toBeGreaterThan(0);
      expect(item.sourceIds.filter((id) => !names.includes(id))).toEqual([]);
    }
  });

  it('fingerprints the same way twice', async () => {
    const [first, second] = [await build(), await build()];
    expect(second.items.map((i) => i.fingerprint)).toEqual(first.items.map((i) => i.fingerprint));
  });
});
