import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import pg from 'pg';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { migrate, MIGRATIONS_DIR } from '../../../src/lib/store/migrate.js';
import { createPool } from '../../../src/lib/store/postgresStore.js';
import { TEST_DATABASE_URL } from '../../../src/lib/store/testing.js';

// Each test replays every migration there is into a fresh schema, and that list only grows.
vi.setConfig({ testTimeout: 30_000 });

// Migration 0075 (0.9.0): a recording's timeline can hold a timer step. Postgres only.
const run = TEST_DATABASE_URL === undefined ? describe.skip : describe;
const cleanups: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const c of cleanups) await c();
});

/** A schema migrated up to (and including) `upTo`, plus a function that runs the rest. */
async function migratedTo(upTo: string) {
  const schema = `t_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = createPool(TEST_DATABASE_URL!, { options: `-c search_path=${schema},public` });
  const early = await mkdtemp(join(tmpdir(), 'mig-'));
  for (const f of (await readdir(MIGRATIONS_DIR)).filter(
    (f) => /^\d{4}_.+\.sql$/.test(f) && f <= upTo,
  ))
    await copyFile(new URL(f, MIGRATIONS_DIR), join(early, f));
  await migrate(pool, pathToFileURL(`${early}/`));
  cleanups.push(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
    await rm(early, { recursive: true });
  });
  return { pool, rest: () => migrate(pool) };
}

run('migration 0075: a recording’s timeline takes timer steps', () => {
  it('keeps the events already there, accepts `timer`, and still refuses nonsense', async () => {
    const { pool, rest } = await migratedTo('0074_loot_prepared.sql');
    const [campaign, recording] = [randomUUID(), randomUUID()];
    await pool.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'S', 1)`, [
      campaign,
    ]);
    await pool.query(
      `INSERT INTO recordings (id, campaign_id, started_at, status) VALUES ($1, $2, 1, 'recording')`,
      [recording, campaign],
    );
    const add = (event: string) =>
      pool.query(`INSERT INTO recording_events (recording_id, event, at) VALUES ($1, $2, 1)`, [
        recording,
        event,
      ]);
    await add('loot');
    await expect(add('timer')).rejects.toThrow(/event_check/);

    await rest();

    await add('timer');
    await expect(add('nonsense')).rejects.toThrow(/event_check/);
    const { rows } = await pool.query(`SELECT event FROM recording_events ORDER BY event`);
    expect(rows.map((r) => r.event)).toEqual(['loot', 'timer']);
  });
});
