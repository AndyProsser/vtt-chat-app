import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { PostgresEvidenceStore } from '../../../src/lib/recall/evidenceStore.js';
import { PostgresPassageStore, type PassageInput } from '../../../src/lib/recall/passageStore.js';
import { openTestDb, TEST_DATABASE_URL, type TestDb } from '../../../src/lib/testing.js';

// The evidence links' SQL, on a real Postgres (skipped without TEST_DATABASE_URL).
const pg = TEST_DATABASE_URL === undefined ? describe.skip : describe;
let db: TestDb;
afterAll(() => (db as TestDb | undefined)?.close());

pg('PostgresEvidenceStore', () => {
  let campaign: string;
  let passages: PostgresPassageStore;
  let evidence: PostgresEvidenceStore;
  const q = (sql: string, args: unknown[] = []) => db.pool.query(sql, args);

  beforeEach(async () => {
    db ??= await openTestDb();
    await db.reset();
    await q('TRUNCATE recall_passages, recall_lexemes');
    campaign = await db.campaign();
    passages = new PostgresPassageStore(db.pool);
    evidence = new PostgresEvidenceStore(db.pool);
  });

  const entry = async (
    name: string,
    over: {
      aliases?: string[];
      visibility?: 'table' | 'dm';
      dmOwned?: boolean;
      campaignId?: string;
    } = {},
  ) => {
    const id = randomUUID();
    await q(
      `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, visibility, dm_owned)
       VALUES ($1, $2, $3, 'person', $4::jsonb, 'approved', 1, $5, $6)`,
      [
        id,
        over.campaignId ?? campaign,
        name,
        JSON.stringify(over.aliases ?? []),
        over.visibility ?? 'table',
        over.dmOwned ?? false,
      ],
    );
    return id;
  };
  const passage = (over: Partial<PassageInput>): PassageInput => ({
    campaignId: campaign,
    source: 'notes',
    recordingId: null,
    atMs: null,
    ref: 'r',
    label: 'x',
    visibility: 'table',
    audience: 'dm',
    sourceIds: [],
    text: '',
    embedding: null,
    model: null,
    ...over,
  });
  const write = (
    source: PassageInput['source'],
    ref: string,
    visibility: 'table' | 'dm',
    texts: string[],
  ) =>
    passages.replace(
      campaign,
      { source, ref },
      texts.map((text) => passage({ source, ref, visibility, text })),
    );
  const links = async (id: string) =>
    (await q('SELECT passage_id FROM glossary_evidence WHERE entry_id = $1', [id])).rowCount;
  const visibilityOf = async (id: string) =>
    (await q('SELECT visibility FROM glossary_terms WHERE id = $1', [id])).rows[0].visibility;

  it('links an entry to the passages that name it, by name or alias, and no others', async () => {
    const osric = await entry('Osric Fennwater', { aliases: ['the ringer'] });
    await write('lore', 'a', 'dm', [
      'Osric Fennwater keeps the bell.',
      'The ringer was late.',
      'Nothing here.',
    ]);
    const result = await evidence.refresh(campaign);
    expect(await links(osric)).toBe(2);
    expect(result.entries).toBe(1);
  });

  it('turns an AI-learned entry DM-only when only DM passages name it, and back when a table one does', async () => {
    const secret = await entry('Crimson Hand', { visibility: 'table' });
    await write('lore', 'n', 'dm', ['The Crimson Hand is behind it all.']);
    expect((await evidence.refresh(campaign)).turnedDm).toBe(1);
    expect(await visibilityOf(secret)).toBe('dm');
    await write('notes', 's1', 'table', ['The party heard of the Crimson Hand in town.']);
    expect((await evidence.refresh(campaign)).turnedTable).toBe(1);
    expect(await visibilityOf(secret)).toBe('table');
  });

  it('never changes what the DM owns, or an entry nothing names', async () => {
    const mine = await entry('Strahd', { visibility: 'dm', dmOwned: true });
    const open = await entry('Mabel', { visibility: 'table', dmOwned: true });
    const unnamed = await entry('Nobody', { visibility: 'table' });
    await write('notes', 's1', 'table', ['Strahd waited. Mabel waved.']);
    await write('lore', 'x', 'dm', ['Mabel is a spy.']);
    await evidence.refresh(campaign);
    expect(await visibilityOf(mine)).toBe('dm');
    expect(await visibilityOf(open)).toBe('table');
    expect(await visibilityOf(unnamed)).toBe('table');
  });

  it('keeps links when a source is saved again unchanged, and drops them when the passage is gone', async () => {
    const osric = await entry('Osric');
    await write('lore', 'a', 'dm', ['Osric rang the bell.']);
    await evidence.refresh(campaign);
    await write('lore', 'a', 'dm', ['Osric rang the bell.']);
    expect((await evidence.refresh(campaign)).pruned).toBe(0);
    expect(await links(osric)).toBe(1);
    await write('lore', 'a', 'dm', ['Someone rang the bell.']);
    expect((await evidence.refresh(campaign)).pruned).toBe(1);
    expect(await links(osric)).toBe(0);
  });

  it('never lets another campaign’s passages back an entry', async () => {
    const osric = await entry('Osric');
    const other = await db.campaign();
    await passages.replace(other, { source: 'lore', ref: 'z' }, [
      passage({
        campaignId: other,
        source: 'lore',
        ref: 'z',
        visibility: 'table',
        text: 'Osric is here.',
      }),
    ]);
    await evidence.refresh(campaign);
    await evidence.refresh(other);
    expect(await links(osric)).toBe(0);
  });

  it('deletes an entry’s links with the entry', async () => {
    const osric = await entry('Osric');
    await write('lore', 'a', 'dm', ['Osric rang the bell.']);
    await evidence.refresh(campaign);
    await q('DELETE FROM glossary_terms WHERE id = $1', [osric]);
    expect((await q('SELECT 1 FROM glossary_evidence')).rowCount).toBe(0);
  });
});
