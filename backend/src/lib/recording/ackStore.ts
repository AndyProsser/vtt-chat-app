/**
 * "This player has heard the recording-start cue for this recording." Tracked per player per
 * recording, and it **expires**: a network blip doesn't replay the cue, but someone who was away
 * for a while hears it again (CLAUDE.md §8.4).
 *
 * Two questions, deliberately kept apart (fixed 2026-12-12):
 * - `hasAcked` (expires) decides whether a rejoining app **replays the cue**.
 * - `heard` (never expires while the recording runs) decides whether audio may be **captured**. Using the expiring
 *   answer for capture dropped everyone from the recording after a pause, an aside or a voice reconnect once 30 minutes
 *   had passed, because nothing acknowledges again on a resume.
 *
 * The state is ephemeral by design, which is why the plan is Valkey with a TTL; the in-memory
 * implementation is the fallback and the test double. Sign-up consent (the standing agreement) is
 * a separate, durable record on the user.
 */
import type { ConsentStore } from './consentStore.js';

export interface AckStore {
  ack(campaignId: string, recordingId: string, userId: string): Promise<void>;
  hasAcked(campaignId: string, recordingId: string, userId: string): Promise<boolean>;
  /** Who has heard the cue for this recording — shown to the DM. */
  ackedBy(campaignId: string, recordingId: string): Promise<string[]>;
  /** Whether this player heard this recording's start cue at any time since it started: the capture gate. */
  heard(campaignId: string, recordingId: string, userId: string): Promise<boolean>;
  /** The recording ended: forget who heard its cue (in memory; the saved record stays with the recording). */
  forget(campaignId: string, recordingId: string): Promise<void>;
}

export interface MemoryAckStoreOptions {
  ttlMs?: number;
  now?: () => number;
  /**
   * Where `heard` is also saved, so a restart does not forget who heard a recording's cue (2026-12-12). Without it
   * (tests, a server with no database) it is memory only.
   */
  consents?: ConsentStore;
  log?: (line: string) => void;
}

/**
 * 30 minutes: long enough to ride out a Wi-Fi drop or a laptop sleep during a session, short
 * enough that someone who wandered off for the evening hears it again. An assumption pending
 * Andy's say-so — it is one constant.
 */
export const DEFAULT_ACK_TTL_MS = 30 * 60_000;

export class MemoryAckStore implements AckStore {
  private readonly acks = new Map<string, number>();
  /** Per recording (`campaign:recording`), everyone who has heard its start cue. Emptied when it stops. */
  private readonly listeners = new Map<string, Set<string>>();
  /** Recordings whose saved listeners have been read into `listeners` since this process started. */
  private readonly loaded = new Set<string>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(private readonly options: MemoryAckStoreOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_ACK_TTL_MS;
    this.now = options.now ?? Date.now;
  }

  async ack(campaignId: string, recordingId: string, userId: string): Promise<void> {
    this.acks.set(key(campaignId, recordingId, userId), this.now() + this.ttlMs);
    const recording = `${campaignId}:${recordingId}`;
    const heard = this.listeners.get(recording) ?? new Set<string>();
    heard.add(userId);
    this.listeners.set(recording, heard);
    this.prune();
    // Saved after memory, and a failed save is only logged: the player did hear it, and this process knows.
    await this.options.consents
      ?.add(recordingId, userId, this.now())
      .catch((error: unknown) =>
        this.options.log?.(
          `could not save that ${userId} heard the start cue of ${recordingId}: ${String(error)}`,
        ),
      );
  }

  async heard(campaignId: string, recordingId: string, userId: string): Promise<boolean> {
    const recording = `${campaignId}:${recordingId}`;
    if (this.listeners.get(recording)?.has(userId)) return true;
    const consents = this.options.consents;
    if (!consents || this.loaded.has(recording)) return false;
    // Once per recording per process (after a restart): read who heard it before; memory is up to date after that.
    const saved = await consents.listeners(recordingId);
    this.loaded.add(recording);
    const set = this.listeners.get(recording) ?? new Set<string>();
    for (const id of saved) set.add(id);
    this.listeners.set(recording, set);
    return set.has(userId);
  }

  async forget(campaignId: string, recordingId: string): Promise<void> {
    this.listeners.delete(`${campaignId}:${recordingId}`);
    this.loaded.delete(`${campaignId}:${recordingId}`);
    const prefix = `${campaignId}:${recordingId}:`;
    for (const k of [...this.acks.keys()]) if (k.startsWith(prefix)) this.acks.delete(k);
  }

  async hasAcked(campaignId: string, recordingId: string, userId: string): Promise<boolean> {
    const expiresAt = this.acks.get(key(campaignId, recordingId, userId));
    return expiresAt !== undefined && expiresAt > this.now();
  }

  async ackedBy(campaignId: string, recordingId: string): Promise<string[]> {
    const prefix = `${campaignId}:${recordingId}:`;
    const now = this.now();
    const users: string[] = [];
    for (const [k, expiresAt] of this.acks) {
      if (k.startsWith(prefix) && expiresAt > now) users.push(k.slice(prefix.length));
    }
    return users;
  }

  private prune(): void {
    if (this.acks.size < 1_000) return;
    const now = this.now();
    for (const [k, expiresAt] of this.acks) if (expiresAt <= now) this.acks.delete(k);
  }
}

const key = (campaignId: string, recordingId: string, userId: string): string =>
  `${campaignId}:${recordingId}:${userId}`;
