import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { mergeHybrid } from '../../../src/lib/recall/search.js';
import { MemoryPassageStore } from '../../../src/lib/recall/passageStore.js';

/**
 * The fixed test questions (the 0.8.0 spike's 14, over the repo's synthetic "Lanterns of Saltmarrow" session): the check
 * every change to search must pass. Words only, because that is what every deployment has (Recall off, or the model
 * still loading); the vectors only add to it. The floor is what History's old every-word query found, 5 of 14, raised
 * to the 11 the words-only index finds today so that a change cannot quietly make it worse.
 */
const here = (name: string) =>
  fileURLToPath(new URL(`../../fixtures/recall/${name}`, import.meta.url));
const passages = readFileSync(here('passages.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as { id: string; sourceType: string; ref: string; text: string });
const queries = JSON.parse(readFileSync(here('queries.json'), 'utf8')) as {
  id: string;
  kind: string;
  q: string;
  expect: string[];
}[];

describe('the fixed test questions', () => {
  it('finds what it found at the spike, with words alone', async () => {
    const store = new MemoryPassageStore();
    const C = 'saltmarrow';
    await store.replace(
      C,
      { source: 'transcript' },
      passages.map((p) => ({
        campaignId: C,
        source: 'transcript' as const,
        recordingId: null,
        atMs: null,
        ref: p.id,
        label: p.id,
        visibility: 'table' as const,
        audience: 'dm' as const,
        sourceIds: [],
        text: p.text,
        embedding: null,
        model: null,
      })),
    );
    await store.refreshLexemes(C);
    let top10 = 0;
    const missed: string[] = [];
    for (const q of queries) {
      const lists = await store.hybrid(C, q.q, null, 'snowflake-arctic-embed:xs', {});
      const found = await store.get(mergeHybrid(lists, 10).words);
      if (found.some((p) => q.expect.includes(p.ref!))) top10++;
      else missed.push(`${q.id} ${q.q}`);
    }
    expect(queries).toHaveLength(14);
    // 11 of 14 today (the spike's full-text figure). The misses need two steps (who is the grandmother, then what she
    // paid): what entry cards and relations are for, not a search fault.
    expect(top10, `missed: ${missed.join('; ')}`).toBeGreaterThanOrEqual(FLOOR);
  });
});

const FLOOR = 11;
