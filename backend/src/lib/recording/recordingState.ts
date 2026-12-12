import { randomUUID } from 'node:crypto';

import { DomainError } from '../errors.js';
import type { RecordingTiming } from './recordingDue.js';

/** The status events every client hears (RECORDING-AND-SUMMARIES.md). */
export type RecordingEvent = 'STARTED' | 'PAUSED' | 'RESUMED' | 'STOPPED';

/** What a client joining mid-recording is told: the *current* state, not the transitions it missed. */
export type RecordingCurrent = 'IN-PROGRESS' | 'PAUSED';

export interface RecordingChange {
  campaignId: string;
  recordingId: string;
  event: RecordingEvent;
  /** Epoch ms (server clock) when the recording started; the same for every change of one recording. */
  startedAt: number;
  /** Epoch ms (server clock) of this change: what the saved timeline records. */
  at: number;
}

/** What is kept of one open recording: enough to put it back after a failed save or a restart. */
export interface RecordingEntry {
  recordingId: string;
  paused: boolean;
  startedAt: number;
  pausedAt: number;
  capturingSince: number;
}

interface Active {
  id: string;
  paused: boolean;
  startedAt: number;
  pausedAt: number;
  capturingSince: number;
}

/**
 * Whether a campaign is recording, and its id. **The server owns this** (CLAUDE.md §10): a flag
 * plus an id, not a lifecycle the clients have to keep in step. Clients are told each change as it
 * happens and the current state when they join.
 *
 * In memory for now; the durable record (start/stop/pause timestamps as session bookmarks) and the
 * link to LiveKit Egress arrive with the records pipeline (ROADMAP Stage 5).
 */
export class RecordingState {
  private readonly active = new Map<string, Active>();
  /** One change at a time per campaign, so a failed save can never undo a later change. */
  private readonly changing = new Map<string, Promise<unknown>>();

  constructor(
    private readonly newId: () => string = randomUUID,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Makes a change and saves it (2026-12-12) before anyone is told: `persist` writes it to the database. If saving fails
   * the change is undone and the error thrown, so memory never claims what the record does not hold. Changes to one
   * campaign run one at a time.
   */
  change(
    campaignId: string,
    action: 'start' | 'pause' | 'resume' | 'stop',
    persist?: (change: RecordingChange) => Promise<void>,
    options: { maxTables?: number } = {},
  ): Promise<RecordingChange> {
    const run = async (): Promise<RecordingChange> => {
      const before = this.entry(campaignId);
      const change =
        action === 'start' ? this.start(campaignId, options) : this[action](campaignId);
      if (persist) {
        try {
          await persist(change);
        } catch (error) {
          this.reset(campaignId, before);
          throw error;
        }
      }
      return change;
    };
    const next = (this.changing.get(campaignId) ?? Promise.resolve()).then(run, run);
    const settled = next.catch(() => undefined);
    this.changing.set(campaignId, settled);
    void settled.then(() => {
      if (this.changing.get(campaignId) === settled) this.changing.delete(campaignId);
    });
    return next;
  }

  /**
   * `maxTables` is the operator's cap on tables recording at once (0 or absent: none). Checked here, in the same
   * synchronous step that takes the slot, so two tables starting at the same moment cannot both pass it (second review).
   */
  start(campaignId: string, options: { maxTables?: number } = {}): RecordingChange {
    if (this.active.has(campaignId)) {
      throw new DomainError('conflict', 'this campaign is already being recorded');
    }
    const limit = options.maxTables ?? 0;
    if (limit > 0 && this.active.size >= limit) {
      const n = this.active.size;
      throw new DomainError(
        'conflict',
        `this server is already recording ${n} table${n === 1 ? '' : 's'}, the most its operator allows at once; try again when one stops`,
      );
    }
    const recordingId = this.newId();
    const startedAt = this.now();
    this.active.set(campaignId, {
      id: recordingId,
      paused: false,
      startedAt,
      pausedAt: 0,
      capturingSince: startedAt,
    });
    return { campaignId, recordingId, event: 'STARTED', startedAt, at: startedAt };
  }

  pause(campaignId: string): RecordingChange {
    const recording = this.require(campaignId);
    if (recording.paused) throw new DomainError('conflict', 'the recording is already paused');
    recording.paused = true;
    recording.pausedAt = this.now();
    return {
      campaignId,
      recordingId: recording.id,
      event: 'PAUSED',
      startedAt: recording.startedAt,
      at: recording.pausedAt,
    };
  }

  resume(campaignId: string): RecordingChange {
    const recording = this.require(campaignId);
    if (!recording.paused) throw new DomainError('conflict', 'the recording is not paused');
    recording.paused = false;
    recording.capturingSince = this.now();
    return {
      campaignId,
      recordingId: recording.id,
      event: 'RESUMED',
      startedAt: recording.startedAt,
      at: recording.capturingSince,
    };
  }

  stop(campaignId: string): RecordingChange {
    const recording = this.require(campaignId);
    this.active.delete(campaignId);
    return {
      campaignId,
      recordingId: recording.id,
      event: 'STOPPED',
      startedAt: recording.startedAt,
      at: this.now(),
    };
  }

  /**
   * Puts back a recording that was open when the server restarted and carries on (capture.ts, `recoverInterrupted`).
   * Nobody is told: every app learns the state when it reconnects, as after any restart.
   */
  restore(campaignId: string, recording: RecordingEntry): void {
    if (this.active.has(campaignId)) return;
    this.reset(campaignId, recording);
  }

  /** A copy of the open recording's entry, to put back with {@link reset} if saving a change fails. */
  entry(campaignId: string): RecordingEntry | undefined {
    const r = this.active.get(campaignId);
    return r
      ? {
          recordingId: r.id,
          paused: r.paused,
          startedAt: r.startedAt,
          pausedAt: r.pausedAt,
          capturingSince: r.capturingSince,
        }
      : undefined;
  }

  /** Puts a campaign's entry back as it was (`undefined`: not recording). */
  reset(campaignId: string, recording: RecordingEntry | undefined): void {
    if (!recording) {
      this.active.delete(campaignId);
      return;
    }
    this.active.set(campaignId, {
      id: recording.recordingId,
      paused: recording.paused,
      startedAt: recording.startedAt,
      pausedAt: recording.pausedAt,
      capturingSince: recording.capturingSince,
    });
  }

  /** The current recording, or `null` if the campaign isn't being recorded. */
  current(
    campaignId: string,
  ): { recordingId: string; status: RecordingCurrent; startedAt: number } | null {
    const recording = this.active.get(campaignId);
    if (!recording) return null;
    return {
      recordingId: recording.id,
      status: recording.paused ? 'PAUSED' : 'IN-PROGRESS',
      startedAt: recording.startedAt,
    };
  }

  /** Every campaign with an open recording, and what its own pause and stop rules need. */
  open(): [campaignId: string, timing: RecordingTiming][] {
    return [...this.active].map(([campaignId, r]) => [campaignId, { ...r }]);
  }

  /** How many campaigns are being recorded right now (paused counts: the recording is open). */
  activeCount(): number {
    return this.active.size;
  }

  /** True only while audio is actually being captured (started or resumed, not paused). */
  isCapturing(campaignId: string): boolean {
    const recording = this.active.get(campaignId);
    return recording !== undefined && !recording.paused;
  }

  private require(campaignId: string): Active {
    const recording = this.active.get(campaignId);
    if (!recording) throw new DomainError('conflict', 'this campaign is not being recorded');
    return recording;
  }
}
