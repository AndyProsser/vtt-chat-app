import type pg from 'pg';

import { mentions, searchableNames } from '../names.js';

/** The most passages linked to one entry; the newest win. */
export const EVIDENCE_PER_ENTRY = 100;

export interface EvidenceResult {
  /** Entries whose links were recomputed. */
  entries: number;
  /** Links to passages that no longer exist, deleted. */
  pruned: number;
  /** Entries that became DM-only because no table passage backs them now. */
  turnedDm: number;
  /** Entries that became visible to the table because a table passage backs them. */
  turnedTable: number;
}

export interface EvidenceStore {
  /** Re-links every entry of the campaign to the passages that name it, prunes dead links and sets visibility. */
  refresh(campaignId: string): Promise<EvidenceResult>;
}

/**
 * Evidence by name (0.8.2): a passage backs an entry when it mentions the entry's name or an alias, by the shared name
 * matcher. Needs no model call. For an entry the AI learned (not the DM's own), visibility follows: `table` while any
 * backing passage is `table`, `dm` when it has backing and none is. An entry with no backing keeps what it has.
 */
export class PostgresEvidenceStore implements EvidenceStore {
  constructor(private readonly pool: pg.Pool) {}

  async refresh(campaignId: string): Promise<EvidenceResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const pruned = await client.query(
        `DELETE FROM glossary_evidence e WHERE e.campaign_id = $1
            AND NOT EXISTS (SELECT 1 FROM recall_passages p WHERE p.id = e.passage_id)`,
        [campaignId],
      );
      const { rows: entries } = await client.query<{
        id: string;
        term: string;
        aliases: string[];
      }>('SELECT id, term, aliases FROM glossary_terms WHERE campaign_id = $1', [campaignId]);
      for (const entry of entries) {
        const names = searchableNames({ name: entry.term, aliases: entry.aliases });
        let ids: string[] = [];
        if (names.length > 0) {
          const { rows } = await client.query<{ id: string; text: string }>(
            `SELECT id, text FROM recall_passages
              WHERE campaign_id = $1
                AND EXISTS (SELECT 1 FROM unnest($2::text[]) n WHERE tsv @@ phraseto_tsquery('english', n))
              ORDER BY created_at DESC, id LIMIT $3`,
            [campaignId, names, EVIDENCE_PER_ENTRY * 3],
          );
          ids = rows
            .filter((r) => mentions(r.text, { name: entry.term, aliases: entry.aliases }))
            .slice(0, EVIDENCE_PER_ENTRY)
            .map((r) => r.id);
        }
        await client.query(
          'DELETE FROM glossary_evidence WHERE entry_id = $1 AND passage_id <> ALL ($2::uuid[])',
          [entry.id, ids],
        );
        if (ids.length > 0)
          await client.query(
            `INSERT INTO glossary_evidence (entry_id, passage_id, campaign_id)
               SELECT $1, p, $3 FROM unnest($2::uuid[]) p ON CONFLICT DO NOTHING`,
            [entry.id, ids, campaignId],
          );
      }
      const turnedDm = await client.query(
        `UPDATE glossary_terms g SET visibility = 'dm'
          WHERE g.campaign_id = $1 AND NOT g.dm_owned AND g.visibility = 'table'
            AND EXISTS (SELECT 1 FROM glossary_evidence e WHERE e.entry_id = g.id)
            AND NOT EXISTS (SELECT 1 FROM glossary_evidence e JOIN recall_passages p ON p.id = e.passage_id
                             WHERE e.entry_id = g.id AND p.visibility = 'table')`,
        [campaignId],
      );
      const turnedTable = await client.query(
        `UPDATE glossary_terms g SET visibility = 'table'
          WHERE g.campaign_id = $1 AND NOT g.dm_owned AND g.visibility = 'dm'
            AND EXISTS (SELECT 1 FROM glossary_evidence e JOIN recall_passages p ON p.id = e.passage_id
                         WHERE e.entry_id = g.id AND p.visibility = 'table')`,
        [campaignId],
      );
      await client.query('COMMIT');
      return {
        entries: entries.length,
        pruned: pruned.rowCount ?? 0,
        turnedDm: turnedDm.rowCount ?? 0,
        turnedTable: turnedTable.rowCount ?? 0,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
