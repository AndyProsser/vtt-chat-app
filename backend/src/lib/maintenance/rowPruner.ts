import { DAY_MS } from '../../consts/index.js';
import type { ScheduleStore } from '../schedule/scheduleStore.js';
import type { Store } from '../store/store.js';

/**
 * How long rows that nobody uses any more are kept before the daily prune deletes them (24/7 review, 2026-12-12).
 * Long enough that an operator looking into a sign-in or a failed job still finds it; short enough that tables the
 * app only ever adds to stop growing on a server that runs for years.
 */
export const PRUNE_AFTER_DAYS = {
  /** A session revoked, or idle (and so already signed out by the offline limit), this long ago. */
  sessions: 90,
  /** A magic link that expired this long ago (used or not). */
  magicLinks: 7,
  /** A notification the player read this long ago. Unread ones are never pruned. */
  notifications: 90,
  /** A finished records job (`JobQueue.clear` keeps the newest and any failed session job still holding later ones back). */
  jobs: 30,
} as const;

/** The one call of the job queue the pruner needs, so this module does not depend on the records worker. */
export interface ClearableJobs {
  clear(before: number): Promise<{ removed: number; heldBack: number }>;
}

export interface PruneResult {
  sessions: number;
  magicLinks: number;
  notifications: number;
  jobs: number;
  connections: number;
}

export class RowPruner {
  constructor(
    private readonly deps: {
      store: Store;
      schedule: ScheduleStore;
      jobs?: ClearableJobs;
      /** The connection log, which keeps its own 7 days. */
      connections?: { prune(): Promise<number> };
      now?: () => number;
    },
  ) {}

  async prune(): Promise<PruneResult> {
    const now = (this.deps.now ?? Date.now)();
    const days = (n: number) => now - n * DAY_MS;
    // Never delete a session the offline limit would still accept, however the operator has set the limit.
    const { offlineLimitDays } = await this.deps.store.getSettings();
    const sessionDays = Math.max(PRUNE_AFTER_DAYS.sessions, offlineLimitDays + 1);
    const signIns = await this.deps.store.pruneSignIns({
      sessionsBefore: days(sessionDays),
      linksBefore: days(PRUNE_AFTER_DAYS.magicLinks),
    });
    const notifications = await this.deps.schedule.pruneNotifications(
      days(PRUNE_AFTER_DAYS.notifications),
    );
    const jobs = this.deps.jobs
      ? (await this.deps.jobs.clear(days(PRUNE_AFTER_DAYS.jobs))).removed
      : 0;
    const connections = (await this.deps.connections?.prune()) ?? 0;
    return { ...signIns, notifications, jobs, connections };
  }
}
