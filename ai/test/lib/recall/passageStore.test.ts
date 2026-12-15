import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { truncateNormalise } from '../../../src/lib/recall/embeddings.js';
import {
  MemoryPassageStore,
  PostgresPassageStore,
  type PassageInput,
  type PassageStore,
} from '../../../src/lib/recall/passageStore.js';
import { openTestDb, TEST_DATABASE_URL, type TestDb } from '../../../src/lib/testing.js';

const MODEL = 'snowflake-arctic-embed:xs';
/** A unit vector pointing mostly along axis `k`: passages on the same axis are "about" the same thing. */
const axis = (k: number, wobble = 0): number[] =>
  truncateNormalise(
    Array.from({ length: 256 }, (_, i) => (i === k ? 1 : i === k + 1 ? wobble : 0.01)),
    256,
  );

interface Harness {
  store: PassageStore;
  campaign: () => Promise<string>;
  recording: (campaignId: string, startedAt: number) => Promise<string>;
}

const harnesses: [string, () => Promise<Harness & { close?: () => Promise<void> }>][] = [
  [
    'memory',
    async () => ({
      store: new MemoryPassageStore(),
      campaign: async () => randomUUID(),
      recording: async () => randomUUID(),
    }),
  ],
];
let db: TestDb | undefined;
if (TEST_DATABASE_URL !== undefined) {
  harnesses.push([
    'postgres',
    async () => {
      db ??= await openTestDb();
      await db.reset();
      await db.pool.query('TRUNCATE recall_passages, recall_lexemes');
      return {
        store: new PostgresPassageStore(db.pool),
        campaign: () => db!.campaign(),
        recording: async (campaignId, startedAt) => {
          const id = randomUUID();
          await db!.pool.query(
            `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status) VALUES ($1, $2, $3, $3, 'processed')`,
            [id, campaignId, startedAt],
          );
          return id;
        },
      };
    },
  ]);
}
afterAll(() => db?.close());

const input = (campaignId: string, over: Partial<PassageInput>): PassageInput => ({
  campaignId,
  source: 'transcript',
  recordingId: null,
  atMs: null,
  ref: null,
  label: 'Session 1',
  visibility: 'table',
  audience: 'dm',
  sourceIds: [],
  text: 'the party walked on',
  embedding: axis(0),
  model: MODEL,
  ...over,
});

describe.each(harnesses)('the %s passage store', (_name, open) => {
  let h: Harness;
  let campaign: string;
  beforeEach(async () => {
    h = await open();
    campaign = await h.campaign();
  });

  /** 30 ordinary passages plus the few each test looks for. */
  async function seed(extra: Partial<PassageInput>[]) {
    const rec = await h.recording(campaign, 1);
    const filler = Array.from({ length: 30 }, (_, i) =>
      input(campaign, {
        recordingId: rec,
        atMs: i * 1000,
        text: `the party walked on along the road and the rain fell ${i}`,
        embedding: axis(10 + (i % 5)),
      }),
    );
    await h.store.replace(campaign, { source: 'transcript', recordingId: rec }, [
      ...filler,
      ...extra.map((e) => input(campaign, { recordingId: rec, ...e })),
    ]);
    await h.store.refreshLexemes(campaign);
    return rec;
  }

  it('finds a small campaign\u2019s passages by meaning even when a bigger one fills the nearest matches', async () => {
    // A big campaign whose 300 passages all sit right on the query; the small one's only passage is further off.
    const big = await h.campaign();
    await h.store.replace(
      big,
      { source: 'chat' },
      Array.from({ length: 300 }, (_, i) =>
        input(big, { source: 'chat', ref: `m${i}`, text: `big ${i}`, embedding: axis(1) }),
      ),
    );
    await h.store.replace(campaign, { source: 'chat' }, [
      input(campaign, { source: 'chat', ref: 'only', text: 'small', embedding: axis(2) }),
    ]);
    const r = await h.store.hybrid(campaign, 'nothing', axis(1), MODEL, {});
    expect(r.vector).toHaveLength(1);
  });

  it('hands back stored vectors by text, only for this scope and model', async () => {
    const rec = await seed([{ text: 'Osric sold a map', embedding: axis(3) }]);
    const known = await h.store.knownEmbeddings(
      campaign,
      { source: 'transcript', recordingId: rec },
      MODEL,
    );
    const round = (v: number[] | undefined) => v?.map((x) => Math.round(x * 1e5));
    expect(round(known.get('Osric sold a map'))).toEqual(round(axis(3)));
    expect(known.size).toBe(31);
    expect((await h.store.knownEmbeddings(campaign, { source: 'tale' }, MODEL)).size).toBe(0);
    expect(
      (await h.store.knownEmbeddings(campaign, { source: 'transcript', recordingId: rec }, 'other'))
        .size,
    ).toBe(0);
  });

  it('finds a rare name through full-text', async () => {
    await seed([{ text: 'Osric, he said his name was. Smelled of onions.', embedding: axis(3) }]);
    const r = await h.store.hybrid(campaign, 'Osric', null, MODEL, {});
    const [first] = await h.store.get([r.text[0]!]);
    expect(first!.text).toContain('Osric');
  });

  it('searches only what members may read when asked, by words and by meaning', async () => {
    await seed([{ text: 'Osric the peddler sold a forged map', embedding: axis(3) }]);
    await h.store.replace(campaign, { source: 'tale' }, [
      input(campaign, {
        source: 'tale',
        audience: 'members',
        ref: 'session:',
        text: 'A peddler named Osric sold the party a map',
        embedding: axis(3, 0.1),
      }),
    ]);
    await h.store.refreshLexemes(campaign);
    const ids = async (filter: { audience?: 'members' }) => {
      const r = await h.store.hybrid(campaign, 'Osric', axis(3), MODEL, filter);
      return [...new Set([...r.text, ...r.vector])];
    };
    const sourcesOf = async (filter: { audience?: 'members' }) =>
      (await h.store.get(await ids(filter))).map((p) => p.source);

    expect(await sourcesOf({})).toContain('transcript');
    const members = await sourcesOf({ audience: 'members' });
    expect(members).toContain('tale');
    expect(members).not.toContain('transcript');
    expect(members.every((s) => s === 'tale')).toBe(true);
    const [tale] = await h.store.get(await ids({ audience: 'members' }));
    expect(tale!.audience).toBe('members');
  });

  it('refuses to make the transcript, notes, DM brief, DM Notes, lore or chat readable by members', async () => {
    const rec = await h.recording(campaign, 1);
    for (const source of ['transcript', 'notes', 'dm-summary', 'dm-notes', 'lore', 'chat'] as const)
      await expect(
        h.store.replace(campaign, { source }, [
          input(campaign, { source, audience: 'members', recordingId: null }),
        ]),
      ).rejects.toThrow();
    expect(rec).toBeTruthy();
  });

  it("keeps a PDF passage's file and page, and none for anything else", async () => {
    const media = randomUUID();
    await h.store.replace(campaign, { source: 'handout' }, [
      input(campaign, {
        source: 'handout',
        ref: 'h1',
        text: 'Skelling harbour chart, soundings in fathoms',
        mediaId: media,
        page: 3,
      }),
      input(campaign, { source: 'handout', ref: 'h1', text: 'A plain note' }),
    ]);
    await h.store.refreshLexemes(campaign);
    const r = await h.store.hybrid(campaign, 'Skelling', null, MODEL, {});
    const [pdf] = await h.store.get(r.text);
    expect([pdf!.mediaId, pdf!.page]).toEqual([media, 3]);
    const r2 = await h.store.hybrid(campaign, 'plain', null, MODEL, {});
    const [plain] = await h.store.get(r2.text);
    expect([plain!.mediaId, plain!.page]).toEqual([null, null]);
  });

  it('falls back to every word when none of them is rare', async () => {
    await seed([]);
    const r = await h.store.hybrid(campaign, 'the road', null, MODEL, {});
    expect(r.text.length).toBeGreaterThan(0);
    const texts = (await h.store.get(r.text)).map((p) => p.text);
    expect(texts.every((t) => t.includes('road'))).toBe(true);
  });

  it('treats a word added since the last recount as rare', async () => {
    await seed([]);
    await h.store.replace(campaign, { source: 'dm-notes', ref: 'n1' }, [
      input(campaign, { source: 'dm-notes', ref: 'n1', text: 'Quillon the tinker sells lamps' }),
    ]);
    const r = await h.store.hybrid(campaign, 'Quillon', null, MODEL, {});
    const [first] = await h.store.get(r.text.slice(0, 1));
    expect(first?.text).toContain('Quillon');
  });

  it('ranks the nearest vector first', async () => {
    await seed([{ text: 'a peddler with a cart of maps', embedding: axis(3) }]);
    const r = await h.store.hybrid(campaign, 'trader', axis(3, 0.05), MODEL, {});
    const [first] = await h.store.get([r.vector[0]!]);
    expect(first!.text).toContain('peddler');
  });

  it('ignores vectors from another model', async () => {
    await seed([
      { text: 'a peddler with a cart of maps', embedding: axis(3), model: 'other-model' },
    ]);
    const r = await h.store.hybrid(campaign, 'trader', axis(3), MODEL, {});
    const texts = (await h.store.get(r.vector.slice(0, 1))).map((p) => p.text);
    expect(texts.join()).not.toContain('peddler');
  });

  it('filters by session but keeps sources that belong to no session', async () => {
    const rec = await seed([]);
    const other = await h.recording(campaign, 2);
    await h.store.replace(campaign, { source: 'transcript', recordingId: other }, [
      input(campaign, { recordingId: other, text: 'Osric again, elsewhere', embedding: axis(3) }),
    ]);
    await h.store.replace(campaign, { source: 'handout', ref: 'h1' }, [
      input(campaign, {
        source: 'handout',
        ref: 'h1',
        text: 'Osric’s map, a handout',
        embedding: axis(3),
      }),
    ]);
    await h.store.refreshLexemes(campaign);
    const r = await h.store.hybrid(campaign, 'Osric', axis(3), MODEL, { recordingIds: [rec] });
    const sources = (await h.store.get([...r.vector, ...r.text])).map(
      (p) => p.recordingId ?? p.source,
    );
    expect(sources).toContain('handout');
    expect(sources).not.toContain(other);
  });

  it('gives a passage the same id when it is written again with the same text, so what points at it survives', async () => {
    const rec = await h.recording(campaign, 1);
    const scope = { source: 'transcript' as const, recordingId: rec };
    const batch = (texts: string[]) =>
      texts.map((text, i) =>
        input(campaign, { recordingId: rec, atMs: i * 1000, text, embedding: null, model: null }),
      );
    const idsOf = async () =>
      new Map((await h.store.missingEmbeddings(campaign, 100)).map((r) => [r.text, r.id]));
    await h.store.replace(campaign, scope, batch(['alpha one', 'beta two', 'gamma three']));
    const before = await idsOf();
    await h.store.replace(campaign, scope, batch(['alpha one', 'beta CHANGED', 'gamma three']));
    const after = await idsOf();
    expect(after.get('alpha one')).toBe(before.get('alpha one'));
    expect(after.get('gamma three')).toBe(before.get('gamma three'));
    expect(after.get('beta CHANGED')).not.toBe(before.get('beta two'));
  });

  it('gives identical passages in one batch different ids, and another campaign’s the same text a different id', async () => {
    const rec = await h.recording(campaign, 1);
    const other = await h.campaign();
    const otherRec = await h.recording(other, 1);
    const same = (c: string, r: string) =>
      [0, 0].map(() =>
        input(c, { recordingId: r, atMs: 0, text: 'same words', embedding: null, model: null }),
      );
    await h.store.replace(
      campaign,
      { source: 'transcript', recordingId: rec },
      same(campaign, rec),
    );
    await h.store.replace(
      other,
      { source: 'transcript', recordingId: otherRec },
      same(other, otherRec),
    );
    const mine = (await h.store.missingEmbeddings(campaign, 100)).map((r) => r.id);
    const theirs = (await h.store.missingEmbeddings(other, 100)).map((r) => r.id);
    expect(new Set(mine).size).toBe(2);
    expect(mine.some((id) => theirs.includes(id))).toBe(false);
  });

  it('replaces one handout’s passages and leaves the others', async () => {
    for (const ref of ['h1', 'h2'])
      await h.store.replace(campaign, { source: 'handout', ref }, [
        input(campaign, { source: 'handout', ref, text: `handout ${ref}` }),
      ]);
    await h.store.replace(campaign, { source: 'handout', ref: 'h1' }, []);
    const r = await h.store.hybrid(campaign, 'handout', axis(0), MODEL, {});
    const refs = (await h.store.get(r.vector)).map((p) => p.ref);
    expect(refs).toEqual(['h2']);
  });

  it('gives a passage with its neighbours, in time order', async () => {
    const rec = await seed([]);
    const r = await h.store.hybrid(campaign, 'x', axis(10), MODEL, { recordingIds: [rec] });
    const all = await h.store.get(r.vector);
    const middle = all.find((p) => p.atMs === 5000)!;
    const c = await h.store.context(middle.id);
    expect(c!.passage.id).toBe(middle.id);
    expect(c!.before.at(-1)).toContain('rain fell 4');
    expect(c!.after[0]).toContain('rain fell 6');
  });

  it('marks a query’s words in a snippet', async () => {
    await seed([{ text: 'Osric, he said his name was.', embedding: axis(3) }]);
    const r = await h.store.hybrid(campaign, 'Osric', null, MODEL, {});
    const [p] = await h.store.get([r.text[0]!], 'Osric');
    expect(p!.snippet).toContain('<mark>Osric</mark>');
  });

  it('refuses a passage outside the scope it replaces (another campaign, source, session or ref)', async () => {
    const other = await h.campaign();
    const rec = await h.recording(campaign, 1);
    await expect(
      h.store.replace(campaign, { source: 'handout', ref: 'h1' }, [
        input(other, { source: 'handout', ref: 'h1' }),
      ]),
    ).rejects.toThrow(/scope/);
    await expect(
      h.store.replace(campaign, { source: 'handout', ref: 'h1' }, [
        input(campaign, { source: 'chat', ref: 'h1' }),
      ]),
    ).rejects.toThrow(/scope/);
    await expect(
      h.store.replace(campaign, { source: 'handout', ref: 'h1' }, [
        input(campaign, { source: 'handout', ref: 'h2' }),
      ]),
    ).rejects.toThrow(/scope/);
    await expect(
      h.store.replace(campaign, { source: 'transcript', recordingId: rec }, [
        input(campaign, { recordingId: null }),
      ]),
    ).rejects.toThrow(/scope/);
  });

  it('lists and fills passages that have no embedding yet', async () => {
    await h.store.replace(campaign, { source: 'chat', ref: 'c1' }, [
      input(campaign, { source: 'chat', ref: 'c1', text: 'hello', embedding: null, model: null }),
    ]);
    const missing = await h.store.missingEmbeddings(campaign, 10);
    expect(missing.map((m) => m.text)).toEqual(['hello']);
    await h.store.setEmbeddings([{ id: missing[0]!.id, embedding: axis(7), model: MODEL }]);
    expect(await h.store.missingEmbeddings(campaign, 10)).toEqual([]);
  });
});
