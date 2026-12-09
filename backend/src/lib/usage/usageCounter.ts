import { createHash } from 'node:crypto';

import type { UsageStore } from './usageStore.js';

/** Days of counts kept; the flush deletes older rows. */
export const USAGE_KEEP_DAYS = 90;
/** The most distinct (day, campaign, feature) entries held while the store is unreachable; the rest are dropped. */
export const USAGE_MAX_PENDING = 10_000;
/** How long a read of the on/off setting is trusted. */
const ENABLED_TTL_MS = 60_000;
/** How often counts are written. */
export const USAGE_FLUSH_MS = 60_000;

export interface UsageCounterDeps {
  store: UsageStore;
  /** The operator's `usage.counters` setting. */
  enabled: () => Promise<boolean>;
  now?: () => number;
  log?: (line: string) => void;
}

/** A write that keeps failing is dropped after this many tries, so one bad entry never lives forever. */
const MAX_TRIES = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Pending {
  tries: number;
  day: string;
  campaignId: string | null;
  feature: string;
  uses: number;
  people: Set<string>;
}

const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * Counts how often features are used, and by how many people, for the operator (0.8.2, phase 2). Hits are gathered in
 * memory and written together; a person is only ever held as a hash with that day's random salt once written, and the
 * hashes and salt are deleted when the day ends. Off means nothing is held. It never throws into a request.
 */
export class UsageCounter {
  private readonly pendingByKey = new Map<string, Pending>();
  private on = false;
  private checkedAt = -Infinity;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: UsageCounterDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** How many entries wait to be written. */
  pending(): number {
    return this.pendingByKey.size;
  }

  async hit(
    feature: string,
    who: { campaignId?: string | null; userId?: string | null } = {},
  ): Promise<void> {
    try {
      if (!(await this.isOn())) return;
      const campaignId = who.campaignId ?? null;
      if (campaignId !== null && !UUID.test(campaignId)) return;
      const day = dayOf(this.now());
      const key = `${day}|${campaignId ?? ''}|${feature}`;
      let entry = this.pendingByKey.get(key);
      if (entry === undefined) {
        if (this.pendingByKey.size >= USAGE_MAX_PENDING) return;
        entry = { tries: 0, day, campaignId, feature, uses: 0, people: new Set() };
        this.pendingByKey.set(key, entry);
      }
      entry.uses += 1;
      if (who.userId) entry.people.add(who.userId);
    } catch (error) {
      this.deps.log?.(`usage: could not count ${feature}: ${String(error)}`);
    }
  }

  /** Writes what has been gathered. A failure keeps it for the next time. */
  async flush(): Promise<void> {
    const batch = [...this.pendingByKey.entries()];
    this.pendingByKey.clear();
    const failed: [string, Pending][] = [];
    for (const [key, entry] of batch) {
      try {
        const salt = await this.deps.store.salt(entry.day);
        const hashes = [...entry.people].map((id) =>
          createHash('sha256').update(salt).update(id).digest('hex'),
        );
        const fresh = await this.deps.store.unseen(
          entry.day,
          entry.campaignId,
          entry.feature,
          hashes,
        );
        await this.deps.store.add(
          entry.day,
          entry.campaignId,
          entry.feature,
          entry.uses,
          fresh.length,
        );
      } catch (error) {
        this.deps.log?.(`usage: could not write ${entry.feature}: ${String(error)}`);
        entry.tries += 1;
        if (entry.tries < MAX_TRIES) failed.push([key, entry]);
      }
    }
    for (const [key, entry] of failed) {
      if (this.pendingByKey.size >= USAGE_MAX_PENDING) break;
      const again = this.pendingByKey.get(key);
      if (again === undefined) this.pendingByKey.set(key, entry);
      else {
        again.uses += entry.uses;
        again.tries = Math.max(again.tries, entry.tries);
        entry.people.forEach((p) => again.people.add(p));
      }
    }
    try {
      const today = dayOf(this.now());
      const keepSince = dayOf(this.now() - USAGE_KEEP_DAYS * 86_400_000);
      await this.deps.store.closeDay(today, keepSince);
    } catch (error) {
      this.deps.log?.(`usage: could not tidy old days: ${String(error)}`);
    }
  }

  /** Writes every minute until {@link close}. The timer never keeps the process alive. */
  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => void this.flush(), USAGE_FLUSH_MS);
    this.timer.unref();
  }

  async close(): Promise<void> {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    await this.flush();
  }

  private async isOn(): Promise<boolean> {
    const t = this.now();
    if (t - this.checkedAt >= ENABLED_TTL_MS || t < this.checkedAt) {
      this.on = await this.deps.enabled();
      this.checkedAt = t;
      if (!this.on) this.pendingByKey.clear();
    }
    return this.on;
  }
}
