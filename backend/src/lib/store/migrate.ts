import { readdir, readFile } from 'node:fs/promises';

import type pg from 'pg';

/** `backend/migrations/`, resolved from both `src/lib/store/` and `dist/lib/store/`. */
export const MIGRATIONS_DIR = new URL('../../../migrations/', import.meta.url);

/**
 * Applies every `NNNN_name.sql` in `migrations/` that hasn't run yet, in filename order, each in its
 * own transaction. Returns the names it applied. A migration is never edited once released — add a
 * new file instead. An advisory lock keeps two backends starting at once from racing.
 */
export async function migrate(pool: pg.Pool, dir: URL = MIGRATIONS_DIR): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    // A migration (an index on a large table) may take longer than the server pool's statement limit.
    await client.query('SET statement_timeout = 0');
    await client.query('SELECT pg_advisory_lock(727274)');
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
    const done = new Set(
      (await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map(
        (r) => r.name,
      ),
    );
    const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(new URL(file, dir), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw friendlyMigrationError(file, error);
      }
      applied.push(file);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => undefined);
    await client.query('RESET statement_timeout').catch(() => undefined);
    client.release();
  }
  return applied;
}

/**
 * The error a failed migration is reported with. A missing pgvector (0.8.0, Recall) gets a plain message saying what to
 * install, because an operator updating by hand is the likely reader; everything else keeps Postgres's own words.
 */
export function friendlyMigrationError(file: string, error: unknown): Error {
  const message = (error as Error).message;
  if (
    /extension "vector" is not available|could not open extension control file.*vector|permission denied to create extension "vector"/i.test(
      message,
    )
  )
    return new Error(
      `migration ${file} needs the pgvector extension, which this Postgres does not have. ` +
        'Docker Compose: run the vtt-chat-postgres image (`vtt-admin update` switches to it). ' +
        'Native: install `postgresql-<major>-pgvector` for your Postgres major, then start again. ' +
        'Nothing was changed.',
      { cause: error },
    );
  return new Error(`migration ${file} failed: ${message}`, { cause: error });
}
