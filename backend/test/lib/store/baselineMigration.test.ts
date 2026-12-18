import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

import { migrate, MIGRATIONS_DIR } from '../../../src/lib/store/migrate.js';
import { createPool } from '../../../src/lib/store/postgresStore.js';
import { TEST_DATABASE_URL } from '../../../src/lib/store/testing.js';

// The 80 files up to 0.9.2 became one baseline. Postgres only.
const run = TEST_DATABASE_URL === undefined ? describe.skip : describe;
const cleanups: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const c of cleanups) await c();
});

/** A schema whose database says it has already run `names`, with none of their tables. */
async function recorded(names: string[]) {
  const schema = `t_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = createPool(TEST_DATABASE_URL!, { options: `-c search_path=${schema},public` });
  cleanups.push(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  });
  await pool.query(
    `CREATE TABLE ${schema}.schema_migrations (
       name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  );
  for (const name of names)
    await pool.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
  const state = async () => ({
    names: (
      await pool.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')
    ).rows.map((r) => r.name),
    tables: (
      await pool.query<{ tablename: string }>(
        'SELECT tablename FROM pg_tables WHERE schemaname = $1',
        [schema],
      )
    ).rows.map((r) => r.tablename),
  });
  return { pool, state };
}

/** A migrations folder holding the baseline and nothing after it. */
async function onlyBaseline(): Promise<URL> {
  const dir = await mkdtemp(join(tmpdir(), 'baseline-'));
  cleanups.push(() => rm(dir, { recursive: true }));
  await copyFile(new URL('0081_baseline.sql', MIGRATIONS_DIR), join(dir, '0081_baseline.sql'));
  return pathToFileURL(`${dir}/`);
}

run('the migration baseline', () => {
  it('is recorded, and not run, on a database that 0.9.2 brought up to date', async () => {
    const { pool, state } = await recorded(['0001_init.sql', '0080_connection_log.sql']);
    // Only the baseline: later migrations need the tables this stand-in does not have.
    const applied = await migrate(pool, await onlyBaseline());
    expect(applied).not.toContain('0081_baseline.sql');
    expect((await state()).names).toContain('0081_baseline.sql');
    expect((await state()).tables).toEqual(['schema_migrations']);
  });

  it('stops on a database older than 0.9.2, and changes nothing', async () => {
    const before = ['0001_init.sql', '0079_lore_builds_kept.sql'];
    const { pool, state } = await recorded(before);
    await expect(migrate(pool)).rejects.toThrow(/run version 0\.9\.2 once/);
    expect(await state()).toEqual({ names: before, tables: ['schema_migrations'] });
  });
});
