import type { ConnectionKind, ConnectionLogStore } from './connectionLogStore.js';

/** How often one person's link is written down. The clients report every few seconds; the log needs a trend. */
export const SAMPLE_EVERY_MS = 30_000;
/** A bad sample is always kept, but not faster than this per person: a client cannot fill the table by shouting. */
export const BAD_SAMPLE_EVERY_MS = 2_000;
/** An event is kept at most once per second per person and kind of event, however fast a client flips. */
export const EVENT_EVERY_MS = 1_000;
/** Rows waiting to be written; more than this are dropped, so a slow database cannot make the server hold them all. */
export const MAX_PENDING = 200;
/** How long the log is kept (decided 2026-12-18). */
export const KEEP_DAYS = 7;

/** A link that would be audible: heavy loss, a long round trip, or a lot of jitter. */
export const isBadLink = (s: { rttMs: number; jitterMs: number; lossPct: number }): boolean =>
  s.lossPct >= 5 || s.rttMs >= 400 || s.jitterMs >= 60;

/**
 * What the hub tells the connection log: a person's link quality, and when they come and go. Writing is never waited
 * on and never throws into the hub; a log that cannot be written is a missing row, not a dropped frame.
 */
export class ConnectionLog {
  private readonly lastSample = new Map<string, number>();
  private readonly lastEvent = new Map<string, ConnectionKind>();
  private readonly lastEventAt = new Map<string, number>();
  private pending = 0;

  constructor(
    private readonly deps: {
      store: ConnectionLogStore;
      now?: () => number;
      log?: (line: string) => void;
    },
  ) {}

  private now = (): number => (this.deps.now ?? Date.now)();

  /** A link report. Kept at most once per `SAMPLE_EVERY_MS` per person, except a bad one is always kept. */
  sample(
    campaignId: string,
    userId: string,
    s: { rttMs: number; jitterMs: number; packetLossPct: number },
  ): void {
    const key = `${campaignId}:${userId}`;
    const now = this.now();
    const bad = isBadLink({ ...s, lossPct: s.packetLossPct });
    const since = now - (this.lastSample.get(key) ?? -Infinity);
    if (since < (bad ? BAD_SAMPLE_EVERY_MS : SAMPLE_EVERY_MS)) return;
    this.lastSample.set(key, now);
    this.write({
      at: now,
      campaignId,
      userId,
      kind: 'sample',
      rttMs: s.rttMs,
      jitterMs: s.jitterMs,
      lossPct: s.packetLossPct,
    });
  }

  /** Someone came online, went offline, or joined or left voice. A repeat of the last event is ignored. */
  event(campaignId: string, userId: string, kind: Exclude<ConnectionKind, 'sample'>): void {
    const key = `${campaignId}:${userId}:${kind.startsWith('voice') ? 'voice' : 'link'}`;
    if (this.lastEvent.get(key) === kind) return;
    const now = this.now();
    if (now - (this.lastEventAt.get(`${key}:${kind}`) ?? -Infinity) < EVENT_EVERY_MS) return;
    this.lastEventAt.set(`${key}:${kind}`, now);
    this.lastEvent.set(key, kind);
    if (kind === 'offline') this.lastSample.delete(`${campaignId}:${userId}`);
    this.write({
      at: this.now(),
      campaignId,
      userId,
      kind,
      rttMs: null,
      jitterMs: null,
      lossPct: null,
    });
  }

  /** Deletes what is older than the keep time. */
  async prune(): Promise<number> {
    return this.deps.store.prune(this.now() - KEEP_DAYS * 86_400_000);
  }

  private write(row: Parameters<ConnectionLogStore['add']>[0]): void {
    if (this.pending >= MAX_PENDING) return;
    this.pending += 1;
    this.deps.store
      .add(row)
      .catch((error: unknown) => {
        this.deps.log?.(`could not write a connection row: ${String(error)}`);
      })
      .finally(() => {
        this.pending -= 1;
      });
  }
}
