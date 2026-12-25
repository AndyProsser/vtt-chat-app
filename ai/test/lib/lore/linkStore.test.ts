import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { migrate } from '../../../../backend/src/lib/store/migrate.js';
import { createPool } from '../../../../backend/src/lib/store/postgresStore.js';
import { PostgresLinkStore } from '../../../src/lib/lore/linkStore.js';
import { pairKey } from '../../../src/lib/lore/links.js';

const url = process.env.TEST_DATABASE_URL;
const run = url === undefined ? describe.skip : describe;

run('PostgresLinkStore', () => {
  const schema = `t_${randomUUID().replaceAll('-', '')}`;
  if (url === undefined) return;
  const pool = createPool(url, { options: `-c search_path=${schema},public` });
  const ready = pool.query(`CREATE SCHEMA ${schema}`).then(() => migrate(pool));
  afterAll(async () => {
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    await pool.end();
  });

  let campaign: string;
  let store: PostgresLinkStore;
  const entry = async (name: string, status = 'approved') => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO glossary_terms (id, campaign_id, term, status, created_at) VALUES ($1, $2, $3, $4, 1)`,
      [id, campaign, name, status],
    );
    return id;
  };

  beforeEach(async () => {
    await ready;
    campaign = randomUUID();
    await pool.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'C', 1)`, [
      campaign,
    ]);
    store = new PostgresLinkStore(pool);
  });

  it('reads every source with words, archived ones too, and only approved entries', async () => {
    const source = randomUUID();
    await pool.query(
      `INSERT INTO lore_sources (id, campaign_id, title, kind, status, text, content_hash, created_at, updated_at, archived_at)
       VALUES ($1, $2, 't', 'paste', 'ready', 'Greywick', 'h', 1, 1, 2)`,
      [source, campaign],
    );
    const id = await entry('Mira');
    await entry('Maybe', 'suggested');
    expect(await store.sources(campaign)).toEqual([{ id: source, text: 'Greywick' }]);
    expect((await store.entries(campaign)).map((e) => e.id)).toEqual([id]);
    await store.markAsked(source, 'k');
    await store.markAsked(source, 'k');
    expect(await store.asked(source, 'k')).toBe(true);
    expect(await store.asked(source, 'other')).toBe(false);
  });

  it('adds a link with no session, once per pair either way, and none to a missing entry', async () => {
    const [a, b, c] = [await entry('A-one'), await entry('B-two'), await entry('C-three')];
    expect(await store.addLink(campaign, { fromId: a, toId: b, fact: 'f' })).toBe(true);
    expect(await store.addLink(campaign, { fromId: b, toId: a, fact: 'g' })).toBe(false);
    expect(await store.addLink(campaign, { fromId: a, toId: randomUUID(), fact: 'g' })).toBe(false);
    await pool.query(
      `INSERT INTO lore_link_removed (id, campaign_id, from_id, to_id) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), campaign, c, a],
    );
    expect(await store.addLink(campaign, { fromId: a, toId: c, fact: 'g' })).toBe(false);
    const { rows } = await pool.query(
      `SELECT fact, first_recording_id, last_recording_id FROM glossary_relations WHERE campaign_id = $1`,
      [campaign],
    );
    expect(rows).toEqual([{ fact: 'f', first_recording_id: null, last_recording_id: null }]);
    expect(await store.taken(campaign)).toEqual(new Set([pairKey(a, b), pairKey(a, c)]));
  });

  it('keeps one run per campaign', async () => {
    await store.setRun(campaign, { status: 'running', done: 0, total: 2, added: 0 });
    await store.setRun(campaign, { status: 'done', done: 2, total: 2, added: 1 });
    const { rows } = await pool.query(
      `SELECT status, added FROM lore_link_runs WHERE campaign_id = $1`,
      [campaign],
    );
    expect(rows).toEqual([{ status: 'done', added: 1 }]);
  });
});
