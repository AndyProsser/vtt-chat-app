/** What the link run reads and writes (0.9.6). The real one is Postgres; the memory one backs the tests. */
import { randomUUID } from 'node:crypto';

import type { LoreLinkRun } from '@vtt-chat-app/shared';
import type pg from 'pg';

import { pairKey, type FoundLink, type LinkEntry } from './links.js';

export interface LinkStore {
  /** Every source with words, archived ones too: a finished import is normally archived. */
  sources(campaignId: string): Promise<{ id: string; text: string }[]>;
  /** The approved entries. */
  entries(campaignId: string): Promise<LinkEntry[]>;
  /** The pairs already linked, and those whose link the DM deleted, as `pairKey`s. */
  taken(campaignId: string): Promise<Set<string>>;
  asked(sourceId: string, key: string): Promise<boolean>;
  markAsked(sourceId: string, key: string): Promise<void>;
  /** A link with no session on it. False when an end is gone or the pair is taken. */
  addLink(campaignId: string, link: FoundLink): Promise<boolean>;
  setRun(campaignId: string, run: LoreLinkRun): Promise<void>;
}

export class MemoryLinkStore implements LinkStore {
  sourceList: { id: string; text: string }[] = [];
  entryList: LinkEntry[] = [];
  readonly links: FoundLink[] = [];
  readonly removed = new Set<string>();
  readonly askedKeys = new Set<string>();
  run: LoreLinkRun | undefined;

  sources = async () => this.sourceList;
  entries = async () => [...this.entryList];
  taken = async () =>
    new Set([...this.removed, ...this.links.map((l) => pairKey(l.fromId, l.toId))]);
  asked = async (sourceId: string, key: string) => this.askedKeys.has(`${sourceId}|${key}`);
  markAsked = async (sourceId: string, key: string) =>
    void this.askedKeys.add(`${sourceId}|${key}`);
  async addLink(_campaignId: string, link: FoundLink): Promise<boolean> {
    if ((await this.taken()).has(pairKey(link.fromId, link.toId))) return false;
    this.links.push(link);
    return true;
  }
  setRun = async (_campaignId: string, run: LoreLinkRun) => void (this.run = { ...run });
}

export class PostgresLinkStore implements LinkStore {
  constructor(private readonly pool: pg.Pool) {}

  async sources(campaignId: string): Promise<{ id: string; text: string }[]> {
    const { rows } = await this.pool.query<{ id: string; text: string }>(
      `SELECT id, text FROM lore_sources
        WHERE campaign_id = $1 AND status = 'ready' AND text IS NOT NULL ORDER BY created_at, id`,
      [campaignId],
    );
    return rows;
  }

  async entries(campaignId: string): Promise<LinkEntry[]> {
    const { rows } = await this.pool.query<LinkEntry>(
      `SELECT id, term AS name, aliases FROM glossary_terms
        WHERE campaign_id = $1 AND status = 'approved' ORDER BY lower(term)`,
      [campaignId],
    );
    return rows;
  }

  async taken(campaignId: string): Promise<Set<string>> {
    const { rows } = await this.pool.query<{ from_id: string; to_id: string }>(
      `SELECT from_id, to_id FROM glossary_relations WHERE campaign_id = $1
       UNION ALL SELECT from_id, to_id FROM lore_link_removed WHERE campaign_id = $1`,
      [campaignId],
    );
    return new Set(rows.map((r) => pairKey(r.from_id, r.to_id)));
  }

  async asked(sourceId: string, key: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'SELECT 1 FROM lore_link_asked WHERE source_id = $1 AND key = $2',
      [sourceId, key],
    );
    return (rowCount ?? 0) > 0;
  }

  async markAsked(sourceId: string, key: string): Promise<void> {
    // From a SELECT, so a source deleted a moment ago is nothing to write and not a broken foreign key.
    await this.pool.query(
      `INSERT INTO lore_link_asked (source_id, key) SELECT id, $2 FROM lore_sources WHERE id = $1
       ON CONFLICT DO NOTHING`,
      [sourceId, key],
    );
  }

  async addLink(campaignId: string, link: FoundLink): Promise<boolean> {
    const either = `((x.from_id = f.id AND x.to_id = t.id) OR (x.from_id = t.id AND x.to_id = f.id))`;
    const { rowCount } = await this.pool.query(
      `INSERT INTO glossary_relations (id, campaign_id, from_id, to_id, fact)
       SELECT $1, $2, f.id, t.id, $5 FROM glossary_terms f, glossary_terms t
        WHERE f.id = $3 AND f.campaign_id = $2 AND t.id = $4 AND t.campaign_id = $2
          AND NOT EXISTS (SELECT 1 FROM glossary_relations x WHERE ${either})
          AND NOT EXISTS (SELECT 1 FROM lore_link_removed x WHERE ${either})
       ON CONFLICT DO NOTHING`,
      [randomUUID(), campaignId, link.fromId, link.toId, link.fact],
    );
    return (rowCount ?? 0) > 0;
  }

  async setRun(campaignId: string, run: LoreLinkRun): Promise<void> {
    await this.pool.query(
      `INSERT INTO lore_link_runs (campaign_id, status, done, total, added, updated_at)
       SELECT id, $2, $3, $4, $5, $6 FROM campaigns WHERE id = $1
       ON CONFLICT (campaign_id) DO UPDATE SET status = EXCLUDED.status, done = EXCLUDED.done,
         total = EXCLUDED.total, added = EXCLUDED.added, updated_at = EXCLUDED.updated_at`,
      [campaignId, run.status, run.done, run.total, run.added, Date.now()],
    );
  }
}
