import { randomUUID } from 'node:crypto';

import { GLOSSARY_ALIASES_MAX, GLOSSARY_TERM_MAX, GLOSSARY_TERMS_MAX } from '@vtt-chat-app/shared';
import type pg from 'pg';

import type {
  BuildResult,
  CommitResult,
  HeldContent,
  LoreBuildStore,
  SourceToRead,
} from './store.js';
import type { KnownEntry } from './sort.js';

const clip = (s: string, max: number): string => [...s].slice(0, max).join('');

export class PostgresLoreBuildStore implements LoreBuildStore {
  constructor(private readonly pool: pg.Pool) {}

  async sourcesToRead(campaignId: string): Promise<SourceToRead[]> {
    const { rows } = await this.pool.query<SourceToRead>(
      `SELECT s.id, s.title, COALESCE(s.text, '') AS text, s.content_hash AS "contentHash",
              s.kind = 'image' AS picture
         FROM lore_sources s
        WHERE s.campaign_id = $1
          AND ((s.status = 'ready' AND s.text IS NOT NULL) OR (s.kind = 'image' AND s.status = 'no-text'))
          AND (s.built_hash IS DISTINCT FROM s.content_hash
               OR EXISTS (SELECT 1 FROM lore_items i
                           WHERE i.campaign_id = $1 AND i.state = 'waiting' AND i.source_ids ? s.id::text))
        ORDER BY s.created_at, s.id`,
      [campaignId],
    );
    return rows;
  }

  async notes(campaignId: string): Promise<string> {
    const { rows } = await this.pool.query<{ body: string }>(
      'SELECT body FROM gm_notes WHERE campaign_id = $1',
      [campaignId],
    );
    return rows[0]?.body ?? '';
  }

  async known(campaignId: string): Promise<KnownEntry[]> {
    const { rows } = await this.pool.query<KnownEntry>(
      `SELECT id, term AS name, aliases, gist, dm_owned AS "dmOwned" FROM glossary_terms WHERE campaign_id = $1`,
      [campaignId],
    );
    return rows;
  }

  async held(campaignId: string): Promise<HeldContent> {
    const [handouts, loot] = await Promise.all([
      this.pool.query<{ title: string; body: string | null }>(
        `SELECT title, body FROM handouts WHERE campaign_id = $1`,
        [campaignId],
      ),
      // Only what is still on the shelf: loot that was dropped has been found, and may well be found again.
      this.pool.query<{ name: string }>(
        `SELECT name FROM loot_items WHERE campaign_id = $1 AND dropped_at IS NULL`,
        [campaignId],
      ),
    ]);
    return { handouts: handouts.rows, loot: loot.rows.map((r) => r.name) };
  }

  async getChunk(sourceId: string, contentHash: string, index: number): Promise<unknown> {
    const { rows } = await this.pool.query<{ result: unknown }>(
      `SELECT result FROM lore_chunks WHERE source_id = $1 AND content_hash = $2 AND chunk_index = $3`,
      [sourceId, contentHash, index],
    );
    return rows[0]?.result;
  }

  async putChunk(
    sourceId: string,
    contentHash: string,
    index: number,
    result: unknown,
  ): Promise<void> {
    // From a SELECT, so a source deleted a moment ago is nothing to write and not a broken foreign key.
    await this.pool.query(
      `INSERT INTO lore_chunks (source_id, content_hash, chunk_index, result)
       SELECT id, $2, $3, $4::jsonb FROM lore_sources WHERE id = $1
       ON CONFLICT DO NOTHING`,
      [sourceId, contentHash, index, JSON.stringify(result)],
    );
  }

  async activeBuild(campaignId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM lore_builds WHERE campaign_id = $1 AND status IN ('queued', 'running')
        ORDER BY seq DESC LIMIT 1`,
      [campaignId],
    );
    return rows[0]?.id ?? null;
  }

  async setBuild(
    buildId: string,
    state: { status: 'running' | 'failed' | 'done'; done?: number; total?: number },
  ): Promise<boolean> {
    const done = await this.pool.query(
      `UPDATE lore_builds SET status = $2, done = COALESCE($3, done), total = COALESCE($4, total)
        WHERE id = $1 AND status IN ('queued', 'running')`,
      [buildId, state.status, state.done ?? null, state.total ?? null],
    );
    return (done.rowCount ?? 0) > 0;
  }

  async commit(
    campaignId: string,
    buildId: string,
    read: readonly { id: string; contentHash: string }[],
    result: BuildResult,
  ): Promise<CommitResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Locked, so a cancel that lands now waits until this has committed (and then deletes what it wrote).
      const { rowCount: active } = await client.query(
        `SELECT 1 FROM lore_builds WHERE id = $1 AND status IN ('queued', 'running') FOR UPDATE`,
        [buildId],
      );
      if (!active) {
        await client.query('ROLLBACK');
        return 'cancelled';
      }
      const ids = read.map((r) => r.id);
      // Locked, so an edit that lands now waits until this has committed.
      const { rows } = await client.query<{ id: string; content_hash: string }>(
        `SELECT id, content_hash FROM lore_sources WHERE campaign_id = $1 AND id = ANY($2::uuid[]) FOR UPDATE`,
        [campaignId, ids],
      );
      const now = new Map(rows.map((r) => [r.id, r.content_hash]));
      if (read.some((r) => now.get(r.id) !== r.contentHash)) {
        await client.query('ROLLBACK');
        return 'changed';
      }
      await client.query(
        `DELETE FROM lore_items WHERE campaign_id = $1 AND state = 'waiting' AND source_ids ?| $2::text[]`,
        [campaignId, ids],
      );
      const at = Date.now();
      for (const [n, item] of result.items.entries())
        await client.query(
          `INSERT INTO lore_items (id, campaign_id, body, source_ids, fingerprint, created_at, build_id)
           VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7)
           ON CONFLICT (campaign_id, fingerprint) DO NOTHING`,
          [
            randomUUID(),
            campaignId,
            JSON.stringify(item.body),
            JSON.stringify(item.sourceIds),
            item.fingerprint,
            at + n,
            buildId,
          ],
        );
      const { rows: count } = await client.query<{ n: string }>(
        'SELECT count(*) AS n FROM glossary_terms WHERE campaign_id = $1',
        [campaignId],
      );
      let room = GLOSSARY_TERMS_MAX - Number(count[0]?.n ?? 0);
      const made: { id: string; parent: string }[] = [];
      for (const e of result.entries) {
        if (room <= 0) break;
        const name = e.name.trim().replace(/\s+/g, ' ');
        if (name === '' || name.length > GLOSSARY_TERM_MAX) continue;
        const id = randomUUID();
        const done = await client.query(
          `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, gist, source, visibility, dm_owned)
           SELECT $1, $2, $3, $4, $5::jsonb, 'approved', $6, $7, 'import-text', 'dm', TRUE
            WHERE NOT EXISTS (SELECT 1 FROM glossary_terms WHERE campaign_id = $2 AND lower(term) = lower($3))`,
          [
            id,
            campaignId,
            name,
            e.entryKind,
            JSON.stringify(
              e.aliases.filter((a) => a.length <= GLOSSARY_TERM_MAX).slice(0, GLOSSARY_ALIASES_MAX),
            ),
            at,
            clip(e.gist, 400),
          ],
        );
        if (done.rowCount) {
          room -= 1;
          if (e.parent) made.push({ id, parent: e.parent });
        }
      }
      // After all are in: a place may be listed before the place that contains it.
      for (const m of made)
        await client.query(
          `UPDATE glossary_terms c SET parent_id = p.id
             FROM glossary_terms p
            WHERE c.id = $1 AND p.campaign_id = $2 AND lower(p.term) = lower($3) AND p.id <> c.id`,
          [m.id, campaignId, m.parent],
        );
      await client.query(
        `UPDATE lore_sources SET built_hash = content_hash WHERE campaign_id = $1 AND id = ANY($2::uuid[])`,
        [campaignId, ids],
      );
      await client.query(`UPDATE lore_builds SET source_ids = $2::jsonb WHERE id = $1`, [
        buildId,
        JSON.stringify(ids),
      ]);
      await client.query('COMMIT');
      return 'written';
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
