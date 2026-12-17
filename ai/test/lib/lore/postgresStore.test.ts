import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { migrate } from '../../../../backend/src/lib/store/migrate.js';
import { createPool } from '../../../../backend/src/lib/store/postgresStore.js';
import { PostgresLoreBuildStore } from '../../../src/lib/lore/postgresStore.js';

const url = process.env.TEST_DATABASE_URL;
const run = url === undefined ? describe.skip : describe;

run('PostgresLoreBuildStore', () => {
  const schema = `t_${randomUUID().replaceAll('-', '')}`;
  // Only with a database: a skipped suite's body still runs, and must not try to connect to anything.
  if (url === undefined) return;
  const pool = createPool(url, { options: `-c search_path=${schema},public` });
  const ready = pool.query(`CREATE SCHEMA ${schema}`).then(() => migrate(pool));
  afterAll(async () => {
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    await pool.end();
  });

  let campaign: string;
  let store: PostgresLoreBuildStore;
  const source = async (hash = 'h1', built: string | null = null, status = 'ready') => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO lore_sources (id, campaign_id, title, kind, status, text, content_hash, built_hash, created_at, updated_at)
       VALUES ($1, $2, 't', 'paste', $5, 'Greywick', $3, $4, 1, 1)`,
      [id, campaign, hash, built, status],
    );
    return id;
  };
  const running = async (status = 'running') => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO lore_builds (id, campaign_id, status, created_at) VALUES ($1, $2, $3, 1)`,
      [id, campaign, status],
    );
    return id;
  };
  const loot = (sourceId: string, fingerprint: string) => ({
    body: { kind: 'loot' as const, name: 'Lantern', description: '', quantity: 1 },
    sourceIds: [sourceId],
    fingerprint,
  });
  const entry = (name: string, parent: string | null = null) => ({
    entryKind: 'place' as const,
    name,
    aliases: ['x'],
    gist: 'a place',
    parent,
    excerpt: '',
  });

  beforeEach(async () => {
    await ready;
    campaign = randomUUID();
    await pool.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'C', 1)`, [
      campaign,
    ]);
    store = new PostgresLoreBuildStore(pool);
  });

  it('reads sources that are ready and new, changed, or behind a waiting suggestion', async () => {
    const fresh = await source();
    const changed = await source('h2', 'h1');
    const answered = await source('h1', 'h1');
    const waiting = await source('h1', 'h1');
    await source('h1', null, 'reading');
    await pool.query(
      `INSERT INTO lore_items (id, campaign_id, body, source_ids, fingerprint, created_at) VALUES ($1, $2, '{}', $3::jsonb, 'w', 1)`,
      [randomUUID(), campaign, JSON.stringify([waiting])],
    );
    const ids = (await store.sourcesToRead(campaign)).map((s) => s.id).sort();
    expect(ids).toEqual([fresh, changed, waiting].sort());
    expect(ids).not.toContain(answered);
  });

  it('lists a campaign’s handouts and its shelved loot, and nothing from another campaign or already dropped', async () => {
    const other = randomUUID();
    await pool.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'D', 1)`, [other]);
    const handout = (campaignId: string, title: string, body: string) =>
      pool.query(
        `INSERT INTO handouts (id, campaign_id, title, kind, body, created_at) VALUES ($1, $2, $3, 'text', $4, 1)`,
        [randomUUID(), campaignId, title, body],
      );
    const lootItem = (campaignId: string, name: string, droppedAt: number | null) =>
      pool.query(
        `INSERT INTO loot_items (id, campaign_id, name, dropped_at) VALUES ($1, $2, $3, $4)`,
        [randomUUID(), campaignId, name, droppedAt],
      );
    await handout(campaign, 'A warning', 'Run.');
    await handout(other, 'Not ours', 'Hidden.');
    await lootItem(campaign, 'Lantern', 5);
    await lootItem(campaign, 'Rope', null);
    await lootItem(other, 'Not ours either', 5);
    const held = await store.held(campaign);
    expect(held.handouts).toEqual([{ title: 'A warning', body: 'Run.' }]);
    expect(held.loot).toEqual(['Rope']);
  });

  it('reads a picture once it has been looked at, as a picture with no text', async () => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO lore_sources (id, campaign_id, title, kind, status, content_hash, created_at, updated_at)
       VALUES ($1, $2, 'map', 'image', 'no-text', 'b1', 1, 1)`,
      [id, campaign],
    );
    expect(await store.sourcesToRead(campaign)).toEqual([
      { id, title: 'map', text: '', contentHash: 'b1', picture: true },
    ]);
  });

  it('commits entries as the DM’s own and hidden, links a place to its parent, and marks the source read', async () => {
    const id = await source();
    const build = await running();
    const ok = await store.commit(campaign, build, [{ id, contentHash: 'h1' }], {
      entries: [entry('The Net Loft', 'greywick'), entry('Greywick')],
      items: [loot(id, 'f1')],
    });
    expect(ok).toBe('written');
    const made = await pool.query(`SELECT build_id FROM lore_items WHERE campaign_id = $1`, [
      campaign,
    ]);
    expect(made.rows).toEqual([{ build_id: build }]);
    const read = await pool.query(`SELECT source_ids FROM lore_builds WHERE id = $1`, [build]);
    expect(read.rows).toEqual([{ source_ids: [id] }]);
    const { rows } = await pool.query(
      `SELECT c.term, c.source, c.visibility, c.dm_owned, c.status, c.aliases, p.term AS parent
         FROM glossary_terms c LEFT JOIN glossary_terms p ON p.id = c.parent_id
        WHERE c.campaign_id = $1 ORDER BY c.term`,
      [campaign],
    );
    expect(rows).toEqual([
      {
        term: 'Greywick',
        source: 'import-text',
        visibility: 'dm',
        dm_owned: true,
        status: 'approved',
        aliases: ['x'],
        parent: null,
      },
      {
        term: 'The Net Loft',
        source: 'import-text',
        visibility: 'dm',
        dm_owned: true,
        status: 'approved',
        aliases: ['x'],
        parent: 'Greywick',
      },
    ]);
    expect(await store.sourcesToRead(campaign)).toHaveLength(1); // still behind a waiting item
    expect(await store.known(campaign)).toHaveLength(2);
  });

  it('writes nothing when a source was edited or deleted meanwhile', async () => {
    const id = await source();
    expect(
      await store.commit(campaign, await running(), [{ id, contentHash: 'other' }], {
        entries: [entry('Greywick')],
        items: [loot(id, 'f1')],
      }),
    ).toBe('changed');
    expect(await store.known(campaign)).toEqual([]);
  });

  it('leaves a name that already exists alone, and a skipped suggestion skipped', async () => {
    const id = await source();
    await pool.query(
      `INSERT INTO glossary_terms (id, campaign_id, term, created_at) VALUES ($1, $2, 'GREYWICK', 1)`,
      [randomUUID(), campaign],
    );
    await pool.query(
      `INSERT INTO lore_items (id, campaign_id, body, source_ids, fingerprint, state, created_at) VALUES ($1, $2, '{}', $3::jsonb, 'f1', 'skipped', 1)`,
      [randomUUID(), campaign, JSON.stringify([id])],
    );
    await store.commit(campaign, await running(), [{ id, contentHash: 'h1' }], {
      entries: [entry('Greywick')],
      items: [loot(id, 'f1')],
    });
    expect(await store.known(campaign)).toHaveLength(1);
    const { rows } = await pool.query(`SELECT state FROM lore_items WHERE campaign_id = $1`, [
      campaign,
    ]);
    expect(rows).toEqual([{ state: 'skipped' }]);
  });

  it('keeps saved pieces by source version, and updates only a build that is still active', async () => {
    const id = await source();
    await store.putChunk(id, 'h1', 0, { notes: [] });
    expect(await store.getChunk(id, 'h1', 0)).toEqual({ notes: [] });
    expect(await store.getChunk(id, 'h2', 0)).toBeUndefined();
    const [old, active] = [randomUUID(), randomUUID()];
    await pool.query(
      `INSERT INTO lore_builds (id, campaign_id, status, created_at) VALUES ($1, $3, 'done', 1), ($2, $3, 'queued', 2)`,
      [old, active, campaign],
    );
    expect(await store.activeBuild(campaign)).toBe(active);
    expect(await store.setBuild(active, { status: 'running', done: 1, total: 4 })).toBe(true);
    expect(await store.setBuild(old, { status: 'running' })).toBe(false);
    const { rows } = await pool.query(
      `SELECT id, status, done, total FROM lore_builds WHERE campaign_id = $1 ORDER BY seq`,
      [campaign],
    );
    expect(rows).toEqual([
      { id: old, status: 'done', done: 0, total: 0 },
      { id: active, status: 'running', done: 1, total: 4 },
    ]);
  });

  it('writes nothing for a build the DM cancelled, and knows no active build then', async () => {
    const id = await source();
    const build = await running();
    await pool.query('DELETE FROM lore_builds WHERE id = $1', [build]);
    expect(await store.activeBuild(campaign)).toBeNull();
    expect(await store.setBuild(build, { status: 'done' })).toBe(false);
    expect(
      await store.commit(campaign, build, [{ id, contentHash: 'h1' }], {
        entries: [entry('Greywick')],
        items: [loot(id, 'f1')],
      }),
    ).toBe('cancelled');
    expect(await store.known(campaign)).toEqual([]);
    expect(await store.sourcesToRead(campaign)).toHaveLength(1);
  });
});
