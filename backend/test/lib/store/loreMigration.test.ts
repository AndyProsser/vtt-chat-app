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

// Migration 0076 (0.9.1): Lore Import's tables replace 0059's lore_imports. Postgres only.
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

run('migration 0076: Lore Import', () => {
  it('keeps an old import that has text as a ready pasted source, and drops the old table', async () => {
    const { pool, rest } = await migratedTo('0075_recording_event_timer.sql');
    const campaign = randomUUID();
    await pool.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'S', 1)`, [
      campaign,
    ]);
    const kept = randomUUID();
    await pool.query(
      `INSERT INTO lore_imports (id, campaign_id, title, kind, text, created_at)
       VALUES ($1, $3, 'Backstory', 'text', 'Long ago', 7), ($2, $3, 'Silence', 'audio', NULL, 8)`,
      [kept, randomUUID(), campaign],
    );

    await rest();

    const { rows } = await pool.query(`SELECT id, title, kind, status, text FROM lore_sources`);
    expect(rows).toEqual([
      { id: kept, title: 'Backstory', kind: 'paste', status: 'ready', text: 'Long ago' },
    ]);
    const { rows: old } = await pool.query(`SELECT to_regclass('lore_imports') AS t`);
    expect(old[0].t).toBeNull();
  });
});
