import type { LoreBuild, LoreItemBody, LoreLinkRun, LoreSource } from '@vtt-chat-app/shared';
import type pg from 'pg';

/** A source as stored: the wire's `LoreSource` plus what only the server keeps. */
export interface LoreSourceRecord extends Omit<LoreSource, 'built'> {
  campaignId: string;
  text: string | null;
  mediaId: string | null;
  contentHash: string;
  /** The `contentHash` the last finished build read, or null if none has. */
  builtHash: string | null;
  /** When a finished build and a finished review let it go to the archive, or null while it is on the Build screen. */
  archivedAt: number | null;
}

/** A build as stored: the wire's `LoreBuild`, when it was started and which sources the worker read for it. */
export interface LoreBuildRecord extends LoreBuild {
  createdAt: number;
  sourceIds: string[];
}

export interface LoreItemRecord {
  id: string;
  campaignId: string;
  body: LoreItemBody;
  /** The build that made it, or none for one that came before builds were kept (or whose build is gone). */
  buildId?: string | null;
  sourceIds: string[];
  fingerprint: string;
  state: 'waiting' | 'accepted' | 'skipped';
  createdAt: number;
}

/** The latest "Find links" run, and when it last moved. */
export type LoreLinkRunRecord = LoreLinkRun & { updatedAt: number };

/** A build that has ended and has not been announced to the DM yet. */
export interface FinishedBuild {
  id: string;
  campaignId: string;
  status: 'done' | 'failed';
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
  /** Campaigns that hold at least one source: what the daily sweep looks at. */
  campaignIdsWithSources(): Promise<string[]>;
  /** Builds that ended (done or failed) and were not handed out before; each is handed out once. */
  takeFinishedBuilds(): Promise<FinishedBuild[]>;
  /** How much text this campaign's sources hold, in bytes: it counts against the campaign's storage. */
  textBytes(campaignId: string): Promise<number>;
  latestBuild(campaignId: string): Promise<LoreBuild | null>;
  /**
   * Inserts or updates. `createdAt` (default: now) is only used on insert; `sourceIds`, when given, replaces what the
   * build read (the worker records that itself as it commits; this is for tests and tools).
   */
  putBuild(
    campaignId: string,
    build: LoreBuild,
    createdAt?: number,
    sourceIds?: string[],
  ): Promise<void>;
  /** Newest first. */
  listBuilds(campaignId: string): Promise<LoreBuildRecord[]>;
  getBuild(id: string): Promise<(LoreBuildRecord & { campaignId: string }) | undefined>;
  /** Removes a build and the suggestions it made that are still waiting (answered ones stay). Undefined if none. */
  deleteBuild(id: string): Promise<LoreBuildRecord | undefined>;
  getLinkRun(campaignId: string): Promise<LoreLinkRunRecord | null>;
  putLinkRun(campaignId: string, run: LoreLinkRun, updatedAt: number): Promise<void>;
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
  private readonly linkRuns = new Map<string, LoreLinkRunRecord>();
  getLinkRun = async (campaignId: string) => structuredClone(this.linkRuns.get(campaignId) ?? null);
  putLinkRun = async (campaignId: string, run: LoreLinkRun, updatedAt: number) =>
    void this.linkRuns.set(campaignId, { ...run, updatedAt });
  private readonly sources = new Map<string, LoreSourceRecord>();
  private readonly items = new Map<string, LoreItemRecord>();
  private readonly builds = new Map<string, LoreBuildRecord[]>();
  private readonly announced = new Set<string>();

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
  campaignIdsWithSources = async () => [
    ...new Set([...this.sources.values()].map((r) => r.campaignId)),
  ];
  takeFinishedBuilds = async () => {
    const out: FinishedBuild[] = [];
    for (const [campaignId, list] of this.builds)
      for (const b of list)
        if ((b.status === 'done' || b.status === 'failed') && !this.announced.has(b.id)) {
          this.announced.add(b.id);
          out.push({ id: b.id, campaignId, status: b.status });
        }
    return out;
  };
  textBytes = async (campaignId: string) =>
    [...this.sources.values()]
      .filter((r) => r.campaignId === campaignId)
      .reduce((n, r) => n + Buffer.byteLength(r.text ?? ''), 0);
  latestBuild = async (campaignId: string) => {
    const b = this.builds.get(campaignId)?.at(-1);
    return b ? { id: b.id, status: b.status, done: b.done, total: b.total } : null;
  };
  putBuild = async (
    campaignId: string,
    build: LoreBuild,
    createdAt = Date.now(),
    sourceIds?: string[],
  ) => {
    const list = this.builds.get(campaignId) ?? [];
    const at = list.findIndex((b) => b.id === build.id);
    if (at === -1)
      list.push({ ...structuredClone(build), createdAt, sourceIds: [...(sourceIds ?? [])] });
    else
      list[at] = {
        ...list[at]!,
        ...structuredClone(build),
        ...(sourceIds ? { sourceIds: [...sourceIds] } : {}),
      };
    this.builds.set(campaignId, list);
  };
  listBuilds = async (campaignId: string) =>
    structuredClone([...(this.builds.get(campaignId) ?? [])].reverse());
  getBuild = async (id: string) => {
    for (const [campaignId, list] of this.builds) {
      const b = list.find((x) => x.id === id);
      if (b) return { ...structuredClone(b), campaignId };
    }
    return undefined;
  };
  deleteBuild = async (id: string) => {
    for (const [campaignId, list] of this.builds) {
      const at = list.findIndex((x) => x.id === id);
      if (at === -1) continue;
      const [gone] = list.splice(at, 1);
      for (const [itemId, item] of this.items)
        if (item.campaignId === campaignId && item.buildId === id)
          if (item.state === 'waiting') this.items.delete(itemId);
          else item.buildId = null;
      return gone;
    }
    return undefined;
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
  archived_at: string | null;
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
  archivedAt: r.archived_at === null ? null : Number(r.archived_at),
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

type BuildRow = {
  id: string;
  status: LoreBuild['status'];
  done: number;
  total: number;
  created_at: string;
  source_ids: string[];
};
const buildFrom = (r: BuildRow): LoreBuildRecord => ({
  id: r.id,
  status: r.status,
  done: r.done,
  total: r.total,
  createdAt: Number(r.created_at),
  sourceIds: r.source_ids,
});

type ItemRow = {
  id: string;
  campaign_id: string;
  build_id: string | null;
  body: LoreItemBody;
  source_ids: string[];
  fingerprint: string;
  state: LoreItemRecord['state'];
  created_at: string;
};
const itemFrom = (r: ItemRow): LoreItemRecord => ({
  id: r.id,
  campaignId: r.campaign_id,
  ...(r.build_id === null ? {} : { buildId: r.build_id }),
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

  async getLinkRun(campaignId: string): Promise<LoreLinkRunRecord | null> {
    const { rows } = await this.pool.query<LoreLinkRunRecord & { updated_at: string }>(
      'SELECT status, done, total, added, updated_at FROM lore_link_runs WHERE campaign_id = $1',
      [campaignId],
    );
    const r = rows[0];
    if (!r) return null;
    const { status, done, total, added } = r;
    return { status, done, total, added, updatedAt: Number(r.updated_at) };
  }

  async putLinkRun(campaignId: string, run: LoreLinkRun, updatedAt: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO lore_link_runs (campaign_id, status, done, total, added, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (campaign_id) DO UPDATE SET status = $2, done = $3, total = $4, added = $5, updated_at = $6`,
      [campaignId, run.status, run.done, run.total, run.added, updatedAt],
    );
  }

  async putSource(r: LoreSourceRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO lore_sources (id, campaign_id, title, kind, status, text, media_id, content_hash, built_hash, created_at, updated_at, archived_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET title = $3, status = $5, text = $6, media_id = $7, content_hash = $8,
         built_hash = $9, updated_at = $11, archived_at = $12`,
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
        r.archivedAt,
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

  async campaignIdsWithSources(): Promise<string[]> {
    const { rows } = await this.pool.query<{ campaign_id: string }>(
      'SELECT DISTINCT campaign_id FROM lore_sources',
    );
    return rows.map((r) => r.campaign_id);
  }

  async takeFinishedBuilds(): Promise<FinishedBuild[]> {
    const { rows } = await this.pool.query<{
      id: string;
      campaign_id: string;
      status: 'done' | 'failed';
    }>(
      `UPDATE lore_builds SET notified = TRUE
        WHERE notified = FALSE AND status IN ('done', 'failed')
        RETURNING id, campaign_id, status`,
    );
    return rows.map((r) => ({ id: r.id, campaignId: r.campaign_id, status: r.status }));
  }

  async textBytes(campaignId: string): Promise<number> {
    const { rows } = await this.pool.query<{ n: string }>(
      `SELECT COALESCE(SUM(octet_length(text)), 0)::bigint AS n FROM lore_sources WHERE campaign_id = $1`,
      [campaignId],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async listBuilds(campaignId: string): Promise<LoreBuildRecord[]> {
    const { rows } = await this.pool.query<BuildRow>(
      `SELECT id, status, done, total, created_at, source_ids FROM lore_builds
        WHERE campaign_id = $1 ORDER BY seq DESC`,
      [campaignId],
    );
    return rows.map(buildFrom);
  }

  getBuild(id: string): Promise<(LoreBuildRecord & { campaignId: string }) | undefined> {
    return orUndefined(async () => {
      const { rows } = await this.pool.query<BuildRow & { campaign_id: string }>(
        `SELECT id, campaign_id, status, done, total, created_at, source_ids FROM lore_builds WHERE id = $1`,
        [id],
      );
      return rows[0] ? { ...buildFrom(rows[0]), campaignId: rows[0].campaign_id } : undefined;
    });
  }

  deleteBuild(id: string): Promise<LoreBuildRecord | undefined> {
    return orUndefined(async () => {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`DELETE FROM lore_items WHERE build_id = $1 AND state = 'waiting'`, [
          id,
        ]);
        const { rows } = await client.query<BuildRow>(
          `DELETE FROM lore_builds WHERE id = $1 RETURNING id, status, done, total, created_at, source_ids`,
          [id],
        );
        await client.query('COMMIT');
        return rows[0] ? buildFrom(rows[0]) : undefined;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    });
  }

  async latestBuild(campaignId: string): Promise<LoreBuild | null> {
    const { rows } = await this.pool.query<LoreBuild>(
      `SELECT id, status, done, total FROM lore_builds WHERE campaign_id = $1 ORDER BY seq DESC LIMIT 1`,
      [campaignId],
    );
    return rows[0] ?? null;
  }

  async putBuild(
    campaignId: string,
    b: LoreBuild,
    createdAt = Date.now(),
    sourceIds?: string[],
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO lore_builds (id, campaign_id, status, done, total, created_at, source_ids)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::jsonb, '[]'))
       ON CONFLICT (id) DO UPDATE SET status = $3, done = $4, total = $5,
         source_ids = COALESCE($7::jsonb, lore_builds.source_ids)`,
      [
        b.id,
        campaignId,
        b.status,
        b.done,
        b.total,
        createdAt,
        sourceIds ? JSON.stringify(sourceIds) : null,
      ],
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
        `INSERT INTO lore_items (id, campaign_id, body, source_ids, fingerprint, state, created_at, build_id)
         VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8)
         ON CONFLICT (campaign_id, fingerprint) DO NOTHING`,
        [
          i.id,
          i.campaignId,
          JSON.stringify(i.body),
          JSON.stringify(i.sourceIds),
          i.fingerprint,
          i.state,
          i.createdAt,
          i.buildId ?? null,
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
