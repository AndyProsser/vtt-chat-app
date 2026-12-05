import type { LoreImport, LoreProposal, LoreStatus } from '@vtt-chat-app/shared';
import type pg from 'pg';

/** A lore import as stored (0.8.0, row 5): the wire's `LoreImport` plus what only the server keeps. */
export interface LoreRecord extends LoreImport {
  campaignId: string;
  text: string | null;
  mediaId: string | null;
  proposals: LoreProposal[] | null;
  error: string | null;
}

export interface LoreStore {
  put(record: LoreRecord): Promise<void>;
  get(id: string): Promise<LoreRecord | undefined>;
  list(campaignId: string): Promise<LoreRecord[]>;
  /** Marks it applied, only if it is `ready` now (one conditional update: a second apply does nothing). */
  markApplied(id: string, at: number): Promise<boolean>;
  /** Deletes it, only if it was never applied. Returns the media id it held, or `undefined` if nothing went. */
  deleteUnapplied(id: string): Promise<{ mediaId: string | null } | undefined>;
  /** For the pipeline (0.8.2) and tests: the unsure proposals, and `ready`. */
  setProposals(id: string, proposals: LoreProposal[]): Promise<void>;
}

/** In memory, for tests. */
export class MemoryLoreStore implements LoreStore {
  private readonly rows = new Map<string, LoreRecord>();
  put = async (r: LoreRecord) => void this.rows.set(r.id, structuredClone(r));
  get = async (id: string) => {
    const r = this.rows.get(id);
    return r ? structuredClone(r) : undefined;
  };
  list = async (campaignId: string) =>
    [...this.rows.values()]
      .filter((r) => r.campaignId === campaignId)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => structuredClone(r));
  markApplied = async (id: string, at: number) => {
    const r = this.rows.get(id);
    if (r?.status !== 'ready') return false;
    r.status = 'applied';
    r.appliedAt = at;
    return true;
  };
  deleteUnapplied = async (id: string) => {
    const r = this.rows.get(id);
    if (!r || r.status === 'applied') return undefined;
    this.rows.delete(id);
    return { mediaId: r.mediaId };
  };
  setProposals = async (id: string, proposals: LoreProposal[]) => {
    const r = this.rows.get(id);
    if (r) {
      r.proposals = structuredClone(proposals);
      r.status = 'ready';
    }
  };
}

type Row = {
  id: string;
  campaign_id: string;
  title: string;
  kind: 'text' | 'audio';
  status: LoreStatus;
  text: string | null;
  media_id: string | null;
  proposals: LoreProposal[] | null;
  error: string | null;
  created_at: string;
  applied_at: string | null;
};
const fromRow = (r: Row): LoreRecord => ({
  id: r.id,
  campaignId: r.campaign_id,
  title: r.title,
  kind: r.kind,
  status: r.status,
  text: r.text,
  mediaId: r.media_id,
  proposals: r.proposals,
  error: r.error,
  createdAt: Number(r.created_at),
  appliedAt: r.applied_at === null ? null : Number(r.applied_at),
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

  async put(r: LoreRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO lore_imports (id, campaign_id, title, kind, status, text, media_id, proposals, error, created_at, applied_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET title = $3, status = $5, text = $6, media_id = $7, proposals = $8::jsonb,
         error = $9, applied_at = $11`,
      [
        r.id,
        r.campaignId,
        r.title,
        r.kind,
        r.status,
        r.text,
        r.mediaId,
        r.proposals === null ? null : JSON.stringify(r.proposals),
        r.error,
        r.createdAt,
        r.appliedAt,
      ],
    );
  }

  get(id: string): Promise<LoreRecord | undefined> {
    return orUndefined(async () => {
      const { rows } = await this.pool.query<Row>('SELECT * FROM lore_imports WHERE id = $1', [id]);
      return rows[0] ? fromRow(rows[0]) : undefined;
    });
  }

  async list(campaignId: string): Promise<LoreRecord[]> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM lore_imports WHERE campaign_id = $1 ORDER BY created_at, id',
      [campaignId],
    );
    return rows.map(fromRow);
  }

  async markApplied(id: string, at: number): Promise<boolean> {
    const done = await orUndefined(() =>
      this.pool.query(
        `UPDATE lore_imports SET status = 'applied', applied_at = $2 WHERE id = $1 AND status = 'ready'`,
        [id, at],
      ),
    );
    return (done?.rowCount ?? 0) > 0;
  }

  deleteUnapplied(id: string): Promise<{ mediaId: string | null } | undefined> {
    return orUndefined(async () => {
      const { rows } = await this.pool.query<{ media_id: string | null }>(
        `DELETE FROM lore_imports WHERE id = $1 AND status <> 'applied' RETURNING media_id`,
        [id],
      );
      return rows[0] ? { mediaId: rows[0].media_id } : undefined;
    });
  }

  async setProposals(id: string, proposals: LoreProposal[]): Promise<void> {
    await this.pool.query(
      `UPDATE lore_imports SET proposals = $2::jsonb, status = 'ready' WHERE id = $1`,
      [id, JSON.stringify(proposals)],
    );
  }
}
