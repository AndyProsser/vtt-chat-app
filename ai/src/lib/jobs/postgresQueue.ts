import type pg from 'pg';

import type { Job } from '../../types/index.js';
import type { EnqueueInput, JobQueue } from './queue.js';
import {
  CANCELLED_MESSAGE,
  HOUSEKEEPING_JOB_KINDS,
  ORDERED_JOB_KIND,
  PROGRESS_MAX,
} from './queue.js';

/**
 * The rule that keeps one table's sessions in order (see the contract in queue.ts): true for a row `jq` whose
 * earlier session, in the same campaign, still has a job that is queued, running or failed and not released.
 * Written once so the claim and `blockedBy` agree. `$K` is the job kind parameter's number.
 */
const heldBack = (jq: string, kind: string): string => `(${jq}.kind = ${kind} AND EXISTS (
    SELECT 1 FROM recordings r
    JOIN recordings r0 ON r0.campaign_id = r.campaign_id
      AND (r0.started_at < r.started_at OR (r0.started_at = r.started_at AND r0.id < r.id))
    JOIN jobs j0 ON j0.recording_id = r0.id AND j0.kind = ${kind}
      AND j0.state IN ('queued', 'running', 'failed') AND NOT j0.order_released
    WHERE r.id = ${jq}.recording_id))`;

type Row = Record<string, unknown>;

const toJob = (r: Row): Job => ({
  id: r.id as string,
  kind: r.kind as string,
  recordingId: (r.recording_id as string | null) ?? null,
  campaignId: (r.campaign_id as string | null) ?? null,
  state: r.state as Job['state'],
  attempts: r.attempts as number,
  maxAttempts: r.max_attempts as number,
  runAfter: r.run_after as number,
  lockedUntil: (r.locked_until as number | null) ?? null,
  lockedBy: (r.locked_by as string | null) ?? null,
  lastError: (r.last_error as string | null) ?? null,
  released: (r.order_released as boolean | undefined) ?? false,
  usage: (r.usage as Job['usage']) ?? null,
  models: (r.models as Job['models']) ?? null,
  progress: (r.progress as string | null) ?? null,
  progressAt: r.progress_at === null || r.progress_at === undefined ? null : Number(r.progress_at),
  createdAt: r.created_at as number,
  updatedAt: r.updated_at as number,
});

/** The `jobs` table of `backend/migrations/0003_records.sql`. Safe to run from several workers. */
export class PostgresJobQueue implements JobQueue {
  constructor(private readonly pool: pg.Pool) {}

  async enqueue(input: EnqueueInput, now: number): Promise<Job> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialise enqueues for one recording so the duplicate check below cannot race.
      const scope = input.recordingId ?? input.campaignId;
      if (scope) await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [scope]);
      const existing = await client.query<Row>(
        `SELECT * FROM jobs WHERE kind = $1 AND recording_id IS NOT DISTINCT FROM $2::uuid
           AND campaign_id IS NOT DISTINCT FROM $3::uuid AND state = ANY ($4::text[]) LIMIT 1`,
        [
          input.kind,
          input.recordingId ?? null,
          input.campaignId ?? null,
          input.dedupeQueuedOnly ? ['queued'] : ['queued', 'running'],
        ],
      );
      if (existing.rows[0]) {
        await client.query('COMMIT');
        return toJob(existing.rows[0]);
      }
      const { rows } = await client.query<Row>(
        `INSERT INTO jobs (id, kind, recording_id, campaign_id, max_attempts, run_after, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $5, $3, $6, $4, $4) RETURNING *`,
        [
          input.kind,
          input.recordingId ?? null,
          input.maxAttempts ?? 5,
          now,
          input.campaignId ?? null,
          input.runAfter ?? now,
        ],
      );
      await client.query('COMMIT');
      return toJob(rows[0] as Row);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async claim(now: number, leaseMs: number, workerId?: string): Promise<Job | undefined> {
    // A running job is orphaned when its lease ran out, or when this same worker id holds it (the worker
    // restarted). `IS NOT NULL` keeps an anonymous claimer from matching a NULL locked_by.
    const orphaned = (id: string): string =>
      `state = 'running' AND (locked_until <= $1 OR (${id}::text IS NOT NULL AND locked_by = ${id}::text))`;
    await this.pool.query(
      `UPDATE jobs SET state = 'failed', locked_until = NULL, locked_by = NULL, updated_at = $1,
         last_error = COALESCE(last_error, 'worker stopped responding on the final attempt')
       WHERE ${orphaned('$2')} AND attempts >= max_attempts`,
      [now, workerId ?? null],
    );
    // A queued job waits while an earlier session of its table has a job that has not finished (heldBack).
    const { rows } = await this.pool.query<Row>(
      `UPDATE jobs SET state = 'running', attempts = attempts + 1, locked_until = $1 + $2::bigint, locked_by = $3::text, updated_at = $1
       WHERE id = (
         SELECT jq.id FROM jobs jq
         WHERE ((jq.state = 'queued' AND jq.run_after <= $1 AND NOT ${heldBack('jq', '$4')}) OR (${orphaned('$3')}))
           AND (jq.kind = ANY ($5::text[]) OR NOT EXISTS (SELECT 1 FROM jobs_paused))
         ORDER BY jq.created_at
         FOR UPDATE OF jq SKIP LOCKED
         LIMIT 1)
       RETURNING *`,
      [now, leaseMs, workerId ?? null, ORDERED_JOB_KIND, HOUSEKEEPING_JOB_KINDS],
    );
    return rows[0] ? toJob(rows[0]) : undefined;
  }

  async extendLease(id: string, now: number, leaseMs: number): Promise<void> {
    await this.pool.query(
      `UPDATE jobs SET locked_until = $2 + $3::bigint, updated_at = $2 WHERE id = $1 AND state = 'running'`,
      [id, now, leaseMs],
    );
  }

  async complete(id: string, now: number): Promise<void> {
    await this.pool.query(
      `UPDATE jobs SET state = 'done', locked_until = NULL, locked_by = NULL, last_error = NULL, updated_at = $2
       WHERE id = $1 AND state <> 'cancelled'`,
      [id, now],
    );
  }

  async fail(id: string, error: string, now: number, retryAt: number): Promise<Job> {
    const { rows } = await this.pool.query<Row>(
      `UPDATE jobs SET last_error = $2, locked_until = NULL, locked_by = NULL, updated_at = $3,
         state = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
         run_after = CASE WHEN attempts >= max_attempts THEN run_after ELSE $4 END
       WHERE id = $1 AND state <> 'cancelled' RETURNING *`,
      [id, error.slice(0, 2000), now, retryAt],
    );
    if (rows[0]) return toJob(rows[0]);
    // A cancelled job keeps its state, whatever its worker says afterwards.
    const kept = await this.get(id);
    if (!kept) throw new Error(`no job ${id}`);
    return kept;
  }

  async retry(id: string, now: number): Promise<Job | undefined> {
    const { rows } = await this.pool.query<Row>(
      `UPDATE jobs SET state = 'queued', attempts = 0, run_after = $2, last_error = NULL, order_released = false, updated_at = $2
       WHERE id = $1 AND state = 'failed' RETURNING *`,
      [id, now],
    );
    return rows[0] ? toJob(rows[0]) : undefined;
  }

  async cancel(id: string, now: number): Promise<Job | undefined> {
    try {
      const { rows } = await this.pool.query<Row>(
        `UPDATE jobs SET state = 'cancelled', last_error = $3, updated_at = $2
         WHERE id = $1 AND state IN ('queued', 'running') RETURNING *`,
        [id, now, CANCELLED_MESSAGE],
      );
      return rows[0] ? toJob(rows[0]) : undefined;
    } catch (error) {
      if ((error as { code?: string }).code === '22P02') return undefined; // not a UUID
      throw error;
    }
  }

  async setProgress(id: string, progress: string, now: number): Promise<void> {
    await this.pool.query('UPDATE jobs SET progress = $2, progress_at = $3 WHERE id = $1', [
      id,
      progress.slice(0, PROGRESS_MAX),
      now,
    ]);
  }

  async release(id: string): Promise<Job | undefined> {
    try {
      const { rows } = await this.pool.query<Row>(
        `UPDATE jobs SET order_released = true WHERE id = $1 AND state = 'failed' RETURNING *`,
        [id],
      );
      return rows[0] ? toJob(rows[0]) : undefined;
    } catch (error) {
      if ((error as { code?: string }).code === '22P02') return undefined; // not a UUID
      throw error;
    }
  }

  async blockedBy(id: string): Promise<Job | undefined> {
    const { rows } = await this.pool.query<Row>(
      `SELECT j0.* FROM jobs jq
         JOIN recordings r ON r.id = jq.recording_id
         JOIN recordings r0 ON r0.campaign_id = r.campaign_id
           AND (r0.started_at < r.started_at OR (r0.started_at = r.started_at AND r0.id < r.id))
         JOIN jobs j0 ON j0.recording_id = r0.id AND j0.kind = $2
           AND j0.state IN ('queued', 'running', 'failed') AND NOT j0.order_released
         WHERE jq.id = $1 AND jq.kind = $2
         ORDER BY r0.started_at LIMIT 1`,
      [id, ORDERED_JOB_KIND],
    );
    return rows[0] ? toJob(rows[0]) : undefined;
  }

  async get(id: string): Promise<Job | undefined> {
    try {
      const { rows } = await this.pool.query<Row>('SELECT * FROM jobs WHERE id = $1', [id]);
      return rows[0] ? toJob(rows[0]) : undefined;
    } catch (error) {
      if ((error as { code?: string }).code === '22P02') return undefined; // not a UUID
      throw error;
    }
  }

  async pause(now: number): Promise<number> {
    await this.pool.query('INSERT INTO jobs_paused (since) VALUES ($1) ON CONFLICT DO NOTHING', [
      now,
    ]);
    return (await this.pausedSince()) ?? now;
  }

  async resume(): Promise<boolean> {
    const result = await this.pool.query('DELETE FROM jobs_paused');
    return (result.rowCount ?? 0) > 0;
  }

  async pausedSince(): Promise<number | undefined> {
    const { rows } = await this.pool.query<Row>('SELECT since FROM jobs_paused LIMIT 1');
    return rows[0] ? Number(rows[0].since) : undefined;
  }

  async clear(before: number): Promise<{ removed: number; heldBack: number }> {
    // The newest finished job stays (the status page's last result); so does a failed session job holding its table.
    const keep = `id = (SELECT id FROM jobs WHERE state IN ('done', 'cancelled', 'failed')
                         ORDER BY updated_at DESC, id DESC LIMIT 1)`;
    const holding = `(state = 'failed' AND kind = $2 AND NOT order_released)`;
    const { rows } = await this.pool.query<Row>(
      `SELECT count(*) FILTER (WHERE ${holding}) AS held FROM jobs
       WHERE state IN ('done', 'cancelled', 'failed') AND updated_at < $1 AND NOT (${keep})`,
      [before, ORDERED_JOB_KIND],
    );
    const result = await this.pool.query(
      `DELETE FROM jobs WHERE state IN ('done', 'cancelled', 'failed') AND updated_at < $1
         AND NOT ${holding} AND NOT (${keep})`,
      [before, ORDERED_JOB_KIND],
    );
    return { removed: result.rowCount ?? 0, heldBack: Number(rows[0]?.held ?? 0) };
  }

  async list(states?: Job['state'][]): Promise<Job[]> {
    const { rows } = await this.pool.query<Row>(
      states
        ? 'SELECT * FROM jobs WHERE state = ANY($1) ORDER BY created_at, id'
        : 'SELECT * FROM jobs ORDER BY created_at, id',
      states ? [states] : [],
    );
    return rows.map(toJob);
  }
}
