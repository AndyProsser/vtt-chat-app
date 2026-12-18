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

// Migration 0072 (0.9.0): handouts remember what each player has read. Postgres only.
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

run('migration 0072: handouts remember what each player has read', () => {
  it('marks what a player can already see as read, once, and leaves drafts and other marks alone', async () => {
    const { pool, rest } = await migratedTo('0071_notes_chunks.sql');
    const q = (sql: string, args: unknown[] = []) => pool.query(sql, args);
    const id = () => randomUUID();
    const [dm, alice, bob, campaign] = [id(), id(), id(), id()];
    for (const [u, email, name] of [
      [dm, 'dm@example.com', 'Dee'],
      [alice, 'alice@example.com', 'Alice'],
      [bob, 'bob@example.com', 'Bob'],
    ])
      await q(
        `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at)
         VALUES ($1, $2, $3, '1', 1, 1)`,
        [u, email, name],
      );
    await q(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'Saltmarrow', 1)`, [
      campaign,
    ]);
    for (const [u, role] of [
      [dm, 'dm'],
      [alice, 'player'],
      [bob, 'player'],
    ])
      await q(
        `INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES ($1, $2, $3, 1)`,
        [campaign, u, role],
      );
    const handout = (visibility: string) => {
      const h = id();
      return q(
        `INSERT INTO handouts (id, campaign_id, title, kind, body, visibility, created_by, created_at)
         VALUES ($1, $2, 'H', 'text', 'x', $3, $4, 1)`,
        [h, campaign, visibility, dm],
      ).then(() => h);
    };
    const everyone = await handout('all');
    const some = await handout('some');
    const draft = await handout('dm');
    await q(`INSERT INTO handout_recipients (handout_id, user_id) VALUES ($1, $2)`, [some, alice]);
    await q(
      `INSERT INTO handout_marks (handout_id, user_id, pinned, archived) VALUES ($1, $2, true, false)`,
      [everyone, alice],
    );

    await rest();

    const { rows } = await q(
      `SELECT handout_id, user_id, pinned, read_at IS NOT NULL AS read FROM handout_marks`,
    );
    const mark = (h: string, u: string) => rows.find((r) => r.handout_id === h && r.user_id === u);
    expect(mark(everyone, alice)).toMatchObject({ pinned: true, read: true }); // the pin survives
    expect(mark(everyone, bob)).toMatchObject({ pinned: false, read: true });
    expect(mark(some, alice)).toMatchObject({ read: true });
    expect(mark(some, bob)).toBeUndefined(); // it was never shown to Bob
    expect(rows.filter((r) => r.handout_id === draft)).toEqual([]); // a draft is nobody's
    expect(rows.filter((r) => r.user_id === dm)).toEqual([]); // the DM keeps no read state
  });
});
