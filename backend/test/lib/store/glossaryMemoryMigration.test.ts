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

// Migration 0058 (0.8.0): campaign memory moves into the glossary. Postgres only.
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

run('migration 0058: memory joins the glossary', () => {
  it('moves memory entries in, lets the DM’s own term win a clash, and keeps the originals', async () => {
    const { pool, rest } = await migratedTo('0057_recall.sql');
    const q = (sql: string, args: unknown[] = []) => pool.query(sql, args);
    const campaign = randomUUID();
    const recording = randomUUID();
    await q(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'Saltmarrow', 1)`, [
      campaign,
    ]);
    await q(
      `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status) VALUES ($1, $2, 10, 20, 'processed')`,
      [recording, campaign],
    );
    // The DM's own term, which a memory entry of the same name (any case) must not overwrite.
    await q(
      `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at)
       VALUES ($1, $2, 'Osric Fennwater', 'person', '["Osric"]', 'approved', 5)`,
      [randomUUID(), campaign],
    );
    const memory = (name: string, kind: string, gist: string, aliases: string[]) =>
      q(
        `INSERT INTO campaign_memory (id, campaign_id, kind, name, aliases, gist, first_recording_id, first_seen, last_seen, times_seen)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, 100, 200, 3)`,
        [randomUUID(), campaign, kind, name, JSON.stringify(aliases), gist, recording],
      );
    await memory('osric fennwater', 'npc', 'ghost bell-ringer under Skelling', ['the ringer']);
    await memory('Mabel Thrupp', 'npc', 'one-eyed ferrywoman, acting harbourmaster', ['Mabel']);
    await memory('Greywick Light', 'location', 'the lighthouse at Gullcrag Point', []);
    await memory('The Drowned Choir', 'faction', 'singers made from the bell’s bronze', []);

    await rest();

    const { rows } = await q(
      `SELECT term, kind, aliases, gist, source, visibility, dm_owned, times_seen, first_recording_id
         FROM glossary_terms WHERE campaign_id = $1 ORDER BY term`,
      [campaign],
    );
    expect(rows.map((r) => [r.term, r.kind, r.source, r.visibility, r.dm_owned])).toEqual([
      ['Greywick Light', 'place', 'session', 'table', false],
      ['Mabel Thrupp', 'person', 'session', 'table', false],
      ['Osric Fennwater', 'person', 'dm', 'dm', true],
      ['The Drowned Choir', 'group', 'session', 'table', false],
    ]);
    const osric = rows.find((r) => r.term === 'Osric Fennwater')!;
    expect(osric.aliases.sort()).toEqual(['Osric', 'the ringer']); // absorbed
    expect(osric.gist).toBe('ghost bell-ringer under Skelling'); // its own was empty
    expect(osric.times_seen).toBe(3);
    expect(osric.first_recording_id).toBe(recording);
    const mabel = rows.find((r) => r.term === 'Mabel Thrupp')!;
    expect(mabel.gist).toBe('one-eyed ferrywoman, acting harbourmaster');

    const kept = await q('SELECT count(*)::int AS n FROM campaign_memory_premerge');
    expect(kept.rows[0].n).toBe(4);
  });

  it('keeps a DM gist the DM already wrote', async () => {
    const { pool, rest } = await migratedTo('0057_recall.sql');
    const campaign = randomUUID();
    await pool.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'C', 1)`, [
      campaign,
    ]);
    await rest(); // 0058 adds gist; a DM gist set after the fact is the DM's
    await pool.query(
      `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, gist)
       VALUES ($1, $2, 'Pell', 'person', '[]', 'approved', 1, 'apologises for everything')`,
      [randomUUID(), campaign],
    );
    const { rows } = await pool.query(
      `SELECT source, dm_owned FROM glossary_terms WHERE term = 'Pell'`,
    );
    expect(rows[0]).toEqual({ source: 'dm', dm_owned: true });
  });
});
