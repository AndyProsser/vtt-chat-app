import type { LoreBuild, LoreItemBody, LoreSource } from '@vtt-chat-app/shared';
import type pg from 'pg';

/** A source as stored: the wire's `LoreSource` plus what only the server keeps. */
export interface LoreSourceRecord extends Omit<LoreSource, 'built'> {
  campaignId: string;
  text: string | null;
  mediaId: string | null;
  contentHash: string;
  /** The `contentHash` the last finished build read, or null if none has. */
  builtHash: string | null;
}

export interface LoreItemRecord {
  id: string;
  campaignId: string;
  body: LoreItemBody;
  sourceIds: string[];
  fingerprint: string;
  state: 'waiting' | 'accepted' | 'skipped';
  createdAt: number;
}

export interface LoreStore {
  putSource(record: LoreSourceRecord): Promise<void>;
  getSource(id: string): Promise<LoreSourceRecord | undefined>;
  /** Oldest first. */
  listSources(campaignId: string): Promise<LoreSourceRecord[]>;
  /** Returns what was deleted, or `undefined` if there was nothing. */
  deleteSource(id: string): Promise<LoreSourceRecord | undefined>;
  /** Deletes the campaign's waiting suggestions that no existing source backs any more. */
  dropOrphanItems(campaignId: string): Promise<void>;
  /** Forgets a source's stored file, touching nothing else about it. */
  clearMedia(id: string): Promise<void>;
  /** How much text this campaign's sources hold, in bytes: it counts against the campaign's storage. */
  textBytes(campaignId: string): Promise<number>;
  latestBuild(campaignId: string): Promise<LoreBuild | null>;
  putBuild(campaignId: string, build: LoreBuild): Promise<void>;
  getItem(id: string): Promise<LoreItemRecord | undefined>;
  listItems(campaignId: string, state: LoreItemRecord['state']): Promise<LoreItemRecord[]>;
  /** An item whose (campaign, fingerprint) already exists is left as it is, so skipped stays skipped. */
  insertItems(items: LoreItemRecord[]): Promise<void>;
  /** waiting → `state` in one conditional update. False when it was not waiting. */
  settleItem(id: string, state: 'accepted' | 'skipped'): Promise<boolean>;
  /** Back to waiting: for an accept whose side effect then failed. */
  reopenItem(id: string): Promise<void>;
}

/** In memory, for tests and a server with no database. */
export class MemoryLoreStore implements LoreStore {
  private readonly sources = new Map<string, LoreSourceRecord>();
  private readonly items = new Map<string, LoreItemRecord>();
  private readonly builds = new Map<string, LoreBuild[]>();

  putSource = async (r: LoreSourceRecord) => void this.sources.set(r.id, structuredClone(r));
  getSource = async (id: string) => structuredClone(this.sources.get(id));
  listSources = async (campaignId: string) =>
    [...this.sources.values()]
      .filter((r) => r.campaignId === campaignId)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => structuredClone(r));
  deleteSource = async (id: string) => {
    const r = this.sources.get(id);
    this.sources.delete(id);
    return r;
  };
  dropOrphanItems = async (campaignId: string) => {
    for (const [id, item] of this.items)
      if (
        item.campaignId === campaignId &&
        item.state === 'waiting' &&
        !item.sourceIds.some((s) => this.sources.has(s))
      )
        this.items.delete(id);
  };
  clearMedia = async (id: string) => {
    const r = this.sources.get(id);
    if (r) r.mediaId = null;
  };
  textBytes = async (campaignId: string) =>
    [...this.sources.values()]
      .filter((r) => r.campaignId === campaignId)
      .reduce((n, r) => n + Buffer.byteLength(r.text ?? ''), 0);
  latestBuild = async (campaignId: string) =>
    structuredClone(this.builds.get(campaignId)?.at(-1) ?? null);
  putBuild = async (campaignId: string, build: LoreBuild) => {
    const list = this.builds.get(campaignId) ?? [];
    const at = list.findIndex((b) => b.id === build.id);
    if (at === -1) list.push(structuredClone(build));
    else list[at] = structuredClone(build);
    this.builds.set(campaignId, list);
  };
  getItem = async (id: string) => structuredClone(this.items.get(id));
  listItems = async (campaignId: string, state: LoreItemRecord['state']) =>
    [...this.items.values()]
      .filter((i) => i.campaignId === campaignId && i.state === state)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((i) => structuredClone(i));
  insertItems = async (items: LoreItemRecord[]) => {
    for (const item of items) {
      const there = [...this.items.values()].some(
        (i) => i.campaignId === item.campaignId && i.fingerprint === item.fingerprint,
      );
      if (!there) this.items.set(item.id, structuredClone(item));
    }
  };
  settleItem = async (id: string, state: 'accepted' | 'skipped') => {
    const item = this.items.get(id);
    if (item?.state !== 'waiting') return false;
    item.state = state;
    return true;
  };
  reopenItem = async (id: string) => {
    const item = this.items.get(id);
    if (item) item.state = 'waiting';
  };
}

type SourceRow = {
  id: string;
  campaign_id: string;
  title: string;
  kind: LoreSource['kind'];
  status: LoreSource['status'];
  text: string | null;
  media_id: string | null;
  content_hash: string;
  built_hash: string | null;
  created_at: string;
  updated_at: string;
};
const sourceFrom = (r: SourceRow): LoreSourceRecord => ({
  id: r.id,
  campaignId: r.campaign_id,
  title: r.title,
  kind: r.kind,
  status: r.status,
  text: r.text,
  mediaId: r.media_id,
  contentHash: r.content_hash,
  builtHash: r.built_hash,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

type ItemRow = {
  id: string;
  campaign_id: string;
  body: LoreItemBody;
  source_ids: string[];
  fingerprint: string;
  state: LoreItemRecord['state'];
  created_at: string;
};
const itemFrom = (r: ItemRow): LoreItemRecord => ({
  id: r.id,
  campaignId: r.campaign_id,
  body: r.body,
  sourceIds: r.source_ids,
  fingerprint: r.fingerprint,
  state: r.state,
  createdAt: Number(r.created_at),
});

const BAD_UUID = '22P02';
const orUndefined = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await work();
  } catch (error) {
    if ((error as { code?: string }).code === BAD_UUID) return undefined;
    throw error;
  }
};

export class PostgresLoreStore implements LoreStore {
  constructor(private readonly pool: pg.Pool) {}

  async putSource(r: LoreSourceRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO lore_sources (id, campaign_id, title, kind, status, text, media_id, content_hash, built_hash, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET title = $3, status = $5, text = $6, media_id = $7, content_hash = $8,
         built_hash = $9, updated_at = $11`,
      [
        r.id,
        r.campaignId,
        r.title,
        r.kind,
        r.status,
        r.text,
        r.mediaId,
        r.contentHash,
        r.builtHash,
        r.createdAt,
        r.updatedAt,
      ],
    );
  }

  getSource(id: string): Promise<LoreSourceRecord | undefined> {
    return orUndefined(async () => {
      const { rows } = await this.pool.query<SourceRow>(
        'SELECT * FROM lore_sources WHERE id = $1',
        [id],
      );
      return rows[0] ? sourceFrom(rows[0]) : undefined;
    });
  }

  async listSources(campaignId: string): Promise<LoreSourceRecord[]> {
    const { rows } = await this.pool.query<SourceRow>(
      'SELECT * FROM lore_sources WHERE campaign_id = $1 ORDER BY created_at, id',
      [campaignId],
    );
    return rows.map(sourceFrom);
  }

  deleteSource(id: string): Promise<LoreSourceRecord | undefined> {
    return orUndefined(async () => {
      const { rows } = await this.pool.query<SourceRow>(
        'DELETE FROM lore_sources WHERE id = $1 RETURNING *',
        [id],
      );
      return rows[0] ? sourceFrom(rows[0]) : undefined;
    });
  }

  async dropOrphanItems(campaignId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM lore_items i
        WHERE i.campaign_id = $1 AND i.state = 'waiting'
          AND NOT EXISTS (SELECT 1 FROM lore_sources s WHERE i.source_ids ? s.id::text)`,
      [campaignId],
    );
  }

  async clearMedia(id: string): Promise<void> {
    await this.pool.query('UPDATE lore_sources SET media_id = NULL WHERE id = $1', [id]);
  }

  async textBytes(campaignId: string): Promise<number> {
    const { rows } = await this.pool.query<{ n: string }>(
      `SELECT COALESCE(SUM(octet_length(text)), 0)::bigint AS n FROM lore_sources WHERE campaign_id = $1`,
      [campaignId],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async latestBuild(campaignId: string): Promise<LoreBuild | null> {
    const { rows } = await this.pool.query<LoreBuild>(
      `SELECT id, status, done, total FROM lore_builds WHERE campaign_id = $1 ORDER BY seq DESC LIMIT 1`,
      [campaignId],
    );
    return rows[0] ?? null;
  }

  async putBuild(campaignId: string, b: LoreBuild): Promise<void> {
    await this.pool.query(
      `INSERT INTO lore_builds (id, campaign_id, status, done, total) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET status = $3, done = $4, total = $5`,
      [b.id, campaignId, b.status, b.done, b.total],
    );
  }

  getItem(id: string): Promise<LoreItemRecord | undefined> {
    return orUndefined(async () => {
      const { rows } = await this.pool.query<ItemRow>('SELECT * FROM lore_items WHERE id = $1', [
        id,
      ]);
      return rows[0] ? itemFrom(rows[0]) : undefined;
    });
  }

  async listItems(campaignId: string, state: LoreItemRecord['state']): Promise<LoreItemRecord[]> {
    const { rows } = await this.pool.query<ItemRow>(
      'SELECT * FROM lore_items WHERE campaign_id = $1 AND state = $2 ORDER BY created_at, id',
      [campaignId, state],
    );
    return rows.map(itemFrom);
  }

  async insertItems(items: LoreItemRecord[]): Promise<void> {
    for (const i of items)
      await this.pool.query(
        `INSERT INTO lore_items (id, campaign_id, body, source_ids, fingerprint, state, created_at)
         VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7)
         ON CONFLICT (campaign_id, fingerprint) DO NOTHING`,
        [
          i.id,
          i.campaignId,
          JSON.stringify(i.body),
          JSON.stringify(i.sourceIds),
          i.fingerprint,
          i.state,
          i.createdAt,
        ],
      );
  }

  async settleItem(id: string, state: 'accepted' | 'skipped'): Promise<boolean> {
    const done = await orUndefined(() =>
      this.pool.query(`UPDATE lore_items SET state = $2 WHERE id = $1 AND state = 'waiting'`, [
        id,
        state,
      ]),
    );
    return (done?.rowCount ?? 0) > 0;
  }

  async reopenItem(id: string): Promise<void> {
    await this.pool.query(`UPDATE lore_items SET state = 'waiting' WHERE id = $1`, [id]);
  }
}
