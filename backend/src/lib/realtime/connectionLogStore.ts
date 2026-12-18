import type pg from 'pg';

export type ConnectionKind = 'sample' | 'online' | 'offline' | 'voice-in' | 'voice-out';

/** One row of the log: a sample of a voice link, or a change in whether someone is connected. */
export interface ConnectionRow {
  /** Milliseconds since the epoch. */
  at: number;
  campaignId: string;
  userId: string;
  kind: ConnectionKind;
  /** Only on a sample. */
  rttMs: number | null;
  jitterMs: number | null;
  lossPct: number | null;
}

export interface ConnectionLogStore {
  add(row: ConnectionRow): Promise<void>;
  /** Rows at or after `since`, oldest first, optionally for one campaign or one person. */
  since(since: number, filter?: { campaignId?: string; userId?: string }): Promise<ConnectionRow[]>;
  /** Deletes rows before `before`; returns how many. */
  prune(before: number): Promise<number>;
  clear(): Promise<void>;
}

/** In memory, for tests and for a server with no database. */
export class MemoryConnectionLogStore implements ConnectionLogStore {
  private rows: ConnectionRow[] = [];

  async add(row: ConnectionRow) {
    this.rows.push({ ...row });
  }

  async since(since: number, filter: { campaignId?: string; userId?: string } = {}) {
    return this.rows
      .filter(
        (r) =>
          r.at >= since &&
          (filter.campaignId === undefined || r.campaignId === filter.campaignId) &&
          (filter.userId === undefined || r.userId === filter.userId),
      )
      .sort((a, b) => a.at - b.at)
      .map((r) => ({ ...r }));
  }

  async prune(before: number) {
    const keep = this.rows.filter((r) => r.at >= before);
    const removed = this.rows.length - keep.length;
    this.rows = keep;
    return removed;
  }

  async clear() {
    this.rows = [];
  }
}

interface Row {
  at: string;
  campaign_id: string;
  user_id: string;
  kind: ConnectionKind;
  rtt_ms: number | null;
  jitter_ms: number | null;
  loss_pct: number | null;
}

export class PostgresConnectionLogStore implements ConnectionLogStore {
  constructor(private readonly pool: pg.Pool) {}

  async add(r: ConnectionRow) {
    await this.pool.query(
      `INSERT INTO connection_log (at, campaign_id, user_id, kind, rtt_ms, jitter_ms, loss_pct)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [r.at, r.campaignId, r.userId, r.kind, r.rttMs, r.jitterMs, r.lossPct],
    );
  }

  async since(since: number, filter: { campaignId?: string; userId?: string } = {}) {
    const { rows } = await this.pool.query<Row>(
      `SELECT at, campaign_id, user_id, kind, rtt_ms, jitter_ms, loss_pct FROM connection_log
        WHERE at >= $1 AND ($2::uuid IS NULL OR campaign_id = $2) AND ($3::uuid IS NULL OR user_id = $3)
        ORDER BY at, id`,
      [since, filter.campaignId ?? null, filter.userId ?? null],
    );
    return rows.map((r) => ({
      at: Number(r.at),
      campaignId: r.campaign_id,
      userId: r.user_id,
      kind: r.kind,
      rttMs: r.rtt_ms,
      jitterMs: r.jitter_ms,
      lossPct: r.loss_pct,
    }));
  }

  async prune(before: number) {
    const { rowCount } = await this.pool.query('DELETE FROM connection_log WHERE at < $1', [
      before,
    ]);
    return rowCount ?? 0;
  }

  async clear() {
    await this.pool.query('DELETE FROM connection_log');
  }
}
