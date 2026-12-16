import type { Segment, SummaryKind } from './index.js';

export type RecordingStatus = 'recording' | 'stopped' | 'processing' | 'processed' | 'failed';

export interface Recording {
  id: string;
  campaignId: string;
  startedAt: number;
  stoppedAt: number | null;
  status: RecordingStatus;
  /** When the DM was warned that this recording's audio will be deleted to free disk space, if ever. */
  audioNoticeAt?: number | null;
}

/** One speaker's audio for one recording, as written by LiveKit Egress. */
export interface RecordingTrack {
  id: string;
  recordingId: string;
  /** The account id of whoever spoke: "who said it" needs no diarisation. */
  speakerId: string;
  speakerName: string;
  filePath: string;
  /** When this track began, relative to the start of the recording. */
  startOffsetMs: number;
  /** Whispers and private-channel audio: never transcribed, never summarised. */
  private: boolean;
  transcribedAt: number | null;
  /** When the raw audio file was deleted (retention or `vtt-admin recording purge`); the text stays. */
  purgedAt?: number | null;
}

export type RecordingEventName =
  /** A step of the campaign timer (protocol 7; written from 0.9.2). */
  | 'timer'
  | 'started'
  | 'paused'
  | 'resumed'
  | 'stopped'
  | 'interrupted'
  /** The DM played or stopped a sound (metadata only: the audio is never recorded). */
  | 'sound'
  /** A scene started or stopped (`detail.name`, `detail.ambience`). */
  | 'scene'
  /** The DM changed their character voice (`detail.voice`, `detail.by`). */
  | 'voice'
  /** The table's voice groups changed (`detail.groups`: name and member names). */
  | 'group'
  /** The DM took a player aside for a private talk (`detail.phase`: start or end, `detail.player`); the audio is never recorded. */
  | 'aside'
  /** A line typed into the table's public chat (never a whisper): `detail` has senderId, senderName, text. */
  | 'chat'
  /**
   * Loot moved: `detail.action` is dropped, given (`to`), taken or stored (`by`), returned, split (`shares`:
   * name and amount, `remainder`) or removed, with the item's `name`, `quantity`, `kind`, `itemType`, `rarity`.
   */
  | 'loot';

export interface RecordingEvent {
  recordingId: string;
  at: number;
  event: RecordingEventName;
  /** For `sound`, `scene`, `voice` and `group`: what happened (names are display text, already cleaned). */
  detail?: Record<string, unknown>;
}

export type SummaryVisibility = 'members' | 'dm';

/**
 * What the summaries table holds: the summaries a model writes, plus the scribe's notes they were written
 * from (kind `notes`, one per recording, Game Master only).
 */
export type StoredSummaryKind = SummaryKind | 'notes';

export interface StoredSummary {
  recordingId: string;
  kind: StoredSummaryKind;
  /** The character, for `kind: 'character'`; empty otherwise. */
  subject: string;
  visibility: SummaryVisibility;
  text: string;
  modelCalls: number;
  createdAt: number;
}

export interface SearchHit {
  recordingId: string;
  source: 'transcript' | 'summary' | 'chat';
  /** For a summary hit, which summary. */
  kind?: StoredSummaryKind;
  speakerName?: string;
  /** For a transcript hit: where in the recording the line was said. */
  atMs?: number;
  /** The matching text with the search terms marked `<mark>…</mark>`; already HTML-escaped around the marks. */
  snippet: string;
}

/** `cancelled` (0.8.3): the operator stopped it (`vtt-admin jobs cancel`); never claimed again, holds nothing back. */
export type JobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

/** Which models a job used, as people read them ("qwen3:8b (remote)"): see `describeJobModels`. */
export interface JobModels {
  transcription: string;
  scribe: string;
  bard: string;
  /** What moved to the local backend because the remote one could not be reached. */
  fellBack?: ('transcription' | 'llm')[];
  /** What the repair ladder did (0.8.3): how often a model was refused or aborted and what was done, and which models answered. */
  repairs?: {
    counts: Record<string, number>;
    models: string[];
    /** Why the memory step taught nothing, or lost part of the session (0.8.3); absent when it learned normally. */
    memory?: string;
  };
}

export interface Job {
  /** Which models the job used, once it has run; absent for a job that has not, or a kind that uses none. */
  models?: JobModels | null;
  /** What the job used of Claude, summed over its attempts; absent when it ran locally. */
  usage?: import('../consts/claude.js').LlmUsage | null;
  id: string;
  kind: string;
  recordingId: string | null;
  /** A campaign-scoped job (0.8.0: a Recall backfill or re-embed); `null` or absent otherwise. */
  campaignId?: string | null;
  state: JobState;
  attempts: number;
  maxAttempts: number;
  runAfter: number;
  lockedUntil: number | null;
  /** The worker (`WORKER_ID`) holding the lease on a running job, when it said who it is. */
  lockedBy?: string | null;
  lastError: string | null;
  /** The operator released this failed job from the order rule, so later sessions of its table no longer wait for it. */
  released?: boolean;
  /** The latest thing the worker said it was doing ("taking notes (part 3)"), for `jobs show` (0.8.3). */
  progress?: string | null;
  progressAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export type { Segment };
