import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { openTestDb, TEST_DATABASE_URL, type TestDb } from '../../../src/lib/testing.js';
import { PostgresJobQueue } from '../../../src/lib/jobs/postgresQueue.js';
import { MemoryJobQueue, type JobQueue } from '../../../src/lib/jobs/queue.js';

/** Behaviour every JobQueue must share. */
function queueContract(
  name: string,
  make: () => Promise<JobQueue>,
  campaignId: (n: number) => Promise<string> = async (n) => `camp-${n}`,
): void {
  describe(`JobQueue contract: ${name}`, () => {
    let q: JobQueue;
    beforeEach(async () => {
      q = await make();
    });

    it('does not add a second job for the same kind while one is queued or running', async () => {
      const a = await q.enqueue({ kind: 'k' }, 1000);
      const b = await q.enqueue({ kind: 'k' }, 1001);
      expect(b.id).toBe(a.id);
      await q.claim(1002, 60_000);
      expect((await q.enqueue({ kind: 'k' }, 1003)).id).toBe(a.id);
      await q.complete(a.id, 1004);
      expect((await q.enqueue({ kind: 'k' }, 1005)).id).not.toBe(a.id);
    });

    it('keeps campaign-scoped jobs apart by campaign, and gives the campaign back on the job', async () => {
      const c1 = await campaignId(1);
      const c2 = await campaignId(2);
      const a = await q.enqueue({ kind: 'index-passages', campaignId: c1 }, 1000);
      expect((await q.enqueue({ kind: 'index-passages', campaignId: c1 }, 1001)).id).toBe(a.id);
      const b = await q.enqueue({ kind: 'index-passages', campaignId: c2 }, 1002);
      expect(b.id).not.toBe(a.id);
      expect((await q.get(a.id))?.campaignId).toBe(c1);
      expect((await q.claim(2000, 60_000))?.campaignId).toBe(c1);
    });

    it('holds a job back until its runAfter', async () => {
      const c = await campaignId(1);
      await q.enqueue({ kind: 'index-passages', campaignId: c, runAfter: 5000 }, 1000);
      expect(await q.claim(2000, 60_000)).toBeUndefined();
      expect((await q.claim(6000, 60_000))?.campaignId).toBe(c);
    });

    it('queues a fresh job behind a running one when asked to (index requests are never swallowed)', async () => {
      const c = await campaignId(1);
      const a = await q.enqueue(
        { kind: 'index-campaign-files', campaignId: c, dedupeQueuedOnly: true },
        1000,
      );
      await q.claim(1001, 60_000);
      const b = await q.enqueue(
        { kind: 'index-campaign-files', campaignId: c, dedupeQueuedOnly: true },
        1002,
      );
      expect(b.id).not.toBe(a.id);
      const again = await q.enqueue(
        { kind: 'index-campaign-files', campaignId: c, dedupeQueuedOnly: true },
        1003,
      );
      expect(again.id).toBe(b.id); // but one queued is enough
    });

    it('claims the oldest due job, counts the attempt and takes a lease', async () => {
      const first = await q.enqueue({ kind: 'a' }, 1000);
      await q.enqueue({ kind: 'b' }, 1001);
      const claimed = await q.claim(2000, 60_000);
      expect(claimed).toMatchObject({
        id: first.id,
        state: 'running',
        attempts: 1,
        lockedUntil: 62_000,
      });
    });

    it('returns nothing when nothing is due, and never hands one job to two claimers', async () => {
      expect(await q.claim(1000, 1000)).toBeUndefined();
      await q.enqueue({ kind: 'a' }, 1000);
      const [x, y] = await Promise.all([q.claim(2000, 60_000), q.claim(2000, 60_000)]);
      expect([x, y].filter(Boolean)).toHaveLength(1);
    });

    it('retries a failed job after its backoff, not before', async () => {
      const job = await q.enqueue({ kind: 'a' }, 1000);
      await q.claim(1000, 60_000);
      const after = await q.fail(job.id, 'boom', 2000, 10_000);
      expect(after).toMatchObject({ state: 'queued', lastError: 'boom', runAfter: 10_000 });
      expect(await q.claim(5000, 60_000)).toBeUndefined();
      expect((await q.claim(10_000, 60_000))?.attempts).toBe(2);
    });

    it('fails for good when the attempts are used up', async () => {
      const job = await q.enqueue({ kind: 'a', maxAttempts: 2 }, 1000);
      await q.claim(1000, 60_000);
      await q.fail(job.id, 'one', 1100, 1200);
      await q.claim(1200, 60_000);
      const last = await q.fail(job.id, 'two', 1300, 1400);
      expect(last).toMatchObject({ state: 'failed', attempts: 2, lastError: 'two' });
      expect(await q.claim(99_999, 60_000)).toBeUndefined();
    });

    it('lets an operator put a failed job back with fresh attempts', async () => {
      const job = await q.enqueue({ kind: 'a', maxAttempts: 1 }, 1000);
      await q.claim(1000, 60_000);
      await q.fail(job.id, 'x', 1100, 1200);
      expect((await q.get(job.id))?.state).toBe('failed');
      expect(await q.retry(job.id, 2000)).toMatchObject({
        state: 'queued',
        attempts: 0,
        lastError: null,
      });
      expect(await q.retry(job.id, 2001)).toBeUndefined(); // only failed jobs can be retried
    });

    it('re-offers a running job whose worker died (lease expired)', async () => {
      const job = await q.enqueue({ kind: 'a' }, 1000);
      await q.claim(1000, 1000);
      expect(await q.claim(1500, 1000)).toBeUndefined(); // lease still held
      const again = await q.claim(2500, 1000);
      expect(again).toMatchObject({ id: job.id, attempts: 2 });
    });

    it('lets a restarted worker with the same id take its own running job back before the lease ends', async () => {
      const job = await q.enqueue({ kind: 'a' }, 1000);
      await q.claim(1000, 300_000, 'worker-1');
      const again = await q.claim(1500, 300_000, 'worker-1'); // restarted: lease has 5 min to run
      expect(again).toMatchObject({ id: job.id, attempts: 2, lockedBy: 'worker-1' });
    });

    it('still honours a lease held by another worker id, or by an unnamed one', async () => {
      await q.enqueue({ kind: 'a' }, 1000);
      await q.claim(1000, 300_000, 'worker-1');
      expect(await q.claim(1500, 300_000, 'worker-2')).toBeUndefined();
      expect(await q.claim(1500, 300_000)).toBeUndefined();
      // and an unnamed claimer's job is not reclaimed by a named worker either
      const q2 = await make();
      await q2.enqueue({ kind: 'b' }, 1000);
      await q2.claim(1000, 300_000);
      expect(await q2.claim(1500, 300_000, 'worker-1')).toBeUndefined();
    });

    it('a same-id restart gives up on its own job once the attempts are used', async () => {
      const job = await q.enqueue({ kind: 'a', maxAttempts: 1 }, 1000);
      await q.claim(1000, 300_000, 'worker-1');
      expect(await q.claim(1500, 300_000, 'worker-1')).toBeUndefined();
      expect(await q.get(job.id)).toMatchObject({ state: 'failed' });
    });

    it('a heartbeat keeps the lease', async () => {
      const job = await q.enqueue({ kind: 'a' }, 1000);
      await q.claim(1000, 1000);
      await q.extendLease(job.id, 1800, 1000);
      expect(await q.claim(2500, 1000)).toBeUndefined();
    });

    it('gives up on a job that keeps killing its worker', async () => {
      const job = await q.enqueue({ kind: 'a', maxAttempts: 2 }, 1000);
      await q.claim(1000, 100);
      await q.claim(2000, 100);
      expect(await q.claim(3000, 100)).toBeUndefined();
      expect(await q.get(job.id)).toMatchObject({ state: 'failed', attempts: 2 });
    });

    describe('cancel (0.8.3)', () => {
      it('cancels a queued job: it is never claimed, and is kept as cancelled', async () => {
        const a = await q.enqueue({ kind: 'k' }, 1000);
        expect((await q.cancel(a.id, 1001))?.state).toBe('cancelled');
        expect(await q.claim(2000, 60_000)).toBeUndefined();
        expect(await q.get(a.id)).toMatchObject({
          state: 'cancelled',
          lastError: 'cancelled by the operator',
        });
      });

      it("keeps a cancelled running job's lease, so the CLI can tell a worker still stopping it from none", async () => {
        const a = await q.enqueue({ kind: 'k' }, 1000);
        await q.claim(1000, 60_000, 'w1');
        await q.cancel(a.id, 1001);
        expect(await q.get(a.id)).toMatchObject({ lockedUntil: 61_000, lockedBy: 'w1' });
        await q.extendLease(a.id, 2000, 60_000); // no longer renewed once cancelled
        expect((await q.get(a.id))?.lockedUntil).toBe(61_000);
      });

      it('cancels a running job, and its worker finishing or failing it later changes nothing', async () => {
        const a = await q.enqueue({ kind: 'k' }, 1000);
        await q.claim(1001, 60_000);
        expect((await q.cancel(a.id, 1002))?.state).toBe('cancelled');
        await q.complete(a.id, 1003);
        expect((await q.get(a.id))?.state).toBe('cancelled');
        expect((await q.fail(a.id, 'aborted', 1004, 1004)).state).toBe('cancelled');
        expect(await q.claim(5000, 60_000)).toBeUndefined();
      });

      it('leaves a finished job alone', async () => {
        const a = await q.enqueue({ kind: 'k' }, 1000);
        await q.claim(1001, 60_000);
        await q.complete(a.id, 1002);
        expect(await q.cancel(a.id, 1003)).toBeUndefined();
        expect((await q.get(a.id))?.state).toBe('done');
      });

      it('lets a fresh job be queued for the same work once one is cancelled', async () => {
        const a = await q.enqueue({ kind: 'k' }, 1000);
        await q.cancel(a.id, 1001);
        const b = await q.enqueue({ kind: 'k' }, 1002);
        expect(b.id).not.toBe(a.id);
        expect(b.state).toBe('queued');
      });
    });

    it('keeps the latest progress line of a job (0.8.3, jobs show)', async () => {
      const a = await q.enqueue({ kind: 'k' }, 1000);
      await q.claim(1001, 60_000);
      await q.setProgress(a.id, 'taking notes (part 3)', 1002);
      await q.setProgress(a.id, 'writing session summary', 1003);
      expect(await q.get(a.id)).toMatchObject({
        progress: 'writing session summary',
        progressAt: 1003,
      });
    });

    it('lists by state', async () => {
      const a = await q.enqueue({ kind: 'a' }, 1000);
      await q.enqueue({ kind: 'b' }, 1001);
      await q.claim(1002, 1000);
      expect((await q.list(['running'])).map((j) => j.id)).toEqual([a.id]);
      expect(await q.list()).toHaveLength(2);
    });

    it('while paused, claims no AI job but still runs housekeeping; resume lets them go (0.8.4)', async () => {
      expect(await q.pausedSince()).toBeUndefined();
      expect(await q.pause(1000)).toBe(1000);
      expect(await q.pause(2000)).toBe(1000);
      expect(await q.pausedSince()).toBe(1000);
      const ai = await q.enqueue({ kind: 'process-recording' }, 1000);
      const housekeeping = await q.enqueue({ kind: 'delete-recording' }, 1001);
      expect((await q.claim(3000, 60_000))?.id).toBe(housekeeping.id);
      expect(await q.claim(3001, 60_000)).toBeUndefined();
      expect(await q.resume()).toBe(true);
      expect(await q.resume()).toBe(false);
      expect((await q.claim(3002, 60_000))?.id).toBe(ai.id);
    });

    it('while paused, does not take back a running AI job whose worker died', async () => {
      const a = await q.enqueue({ kind: 'index-passages' }, 1000);
      await q.claim(1001, 1000);
      await q.pause(1500);
      expect(await q.claim(5000, 60_000)).toBeUndefined();
      await q.resume();
      expect((await q.claim(5001, 60_000))?.id).toBe(a.id);
    });

    it('clears old finished jobs, keeping the newest one and a failed session job that holds its table (0.8.4)', async () => {
      const finish = async (kind: string, at: number, how: 'done' | 'failed' | 'cancelled') => {
        const j = await q.enqueue({ kind, maxAttempts: 1 }, at);
        if (how === 'cancelled') {
          await q.cancel(j.id, at);
          return j.id;
        }
        await q.claim(at, 60_000);
        if (how === 'done') await q.complete(j.id, at);
        else await q.fail(j.id, 'boom', at, at);
        return j.id;
      };
      const oldDone = await finish('a', 1000, 'done');
      const oldCancelled = await finish('b', 1100, 'cancelled');
      const oldFailed = await finish('c', 1200, 'failed');
      const holding = await finish('process-recording', 1300, 'failed');
      const recent = await finish('d', 9000, 'done');
      const newest = await finish('e', 9500, 'done');
      const queued = (await q.enqueue({ kind: 'f' }, 500)).id;

      expect(await q.clear(5000)).toEqual({ removed: 3, heldBack: 1 });
      const left = (await q.list()).map((j) => j.id).sort();
      expect(left).toEqual([holding, recent, newest, queued].sort());
      for (const gone of [oldDone, oldCancelled, oldFailed])
        expect(await q.get(gone)).toBeUndefined();

      // Everything old: the newest finished job still stays. A released failed one may go.
      await q.release(holding);
      expect(await q.clear(100_000)).toEqual({ removed: 2, heldBack: 0 });
      expect((await q.list()).map((j) => j.id).sort()).toEqual([newest, queued].sort());
    });
  });
}

queueContract('memory', async () => new MemoryJobQueue());

if (TEST_DATABASE_URL !== undefined) {
  const db: TestDb = await openTestDb();
  afterAll(() => db.close());
  queueContract(
    'postgres',
    async () => {
      await db.reset();
      return new PostgresJobQueue(db.pool);
    },
    () => db.campaign(),
  );
}
