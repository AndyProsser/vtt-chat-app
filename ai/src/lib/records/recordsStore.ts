import type { AiSettings, BardId, StateHistory } from '@vtt-chat-app/shared';

import type {
  Recording,
  RecordingEvent,
  RecordingEventName,
  RecordingStatus,
  RecordingTrack,
  SearchHit,
  Segment,
  StoredSummary,
  TrackTranscript,
  JobModels,
} from '../../types/index.js';
import type { LlmUsage } from '../../consts/claude.js';
import type { MemoryEntry, MemoryRelation, MemorySuggestion, StoredRelation } from '../memory.js';
import type { VocabularyTerm } from '../vocabulary.js';

/**
 * What the records pipeline needs from storage. Postgres is the real one; the in-memory one backs
 * the tests. Kept narrow on purpose: the privacy rule "a private track is never transcribed" is
 * enforced here (`listTranscripts` never returns private tracks) and again by a database trigger.
 */
/** What {@link RecordsStore.pendingRecallMarks} finds. */
export interface PendingRecallMarks {
  markIds: string[];
  entryIds: string[];
  passages: { id: string; label: string; text: string }[];
}

/** The most marked passages shown to the memory step in one job, and the most characters of each. */
export const RECALL_MARK_MAX_PASSAGES = 8;
export const RECALL_MARK_MAX_CHARS = 1200;

/** One piece of a stretch whose notes an earlier attempt already took (0.8.5). */
export interface StoredNotesChunk {
  /** Where the piece sits in the cut, from zero. */
  index: number;
  /** A hash of the piece's text: a resume only trusts notes whose hash still matches. */
  hash: string;
  /** The scribe's notes for the piece, as written. */
  notes: string;
}

export interface RecordsStore {
  /**
   * Each linked character's sheet at this recording's start and stop, and at the end of the campaign's last earlier
   * recording that has one. Only characters with a snapshot for this recording.
   */
  characterStates(recordingId: string): Promise<StateHistory[]>;

  getRecording(id: string): Promise<Recording | undefined>;
  putRecording(recording: Recording): Promise<void>;
  setRecordingStatus(id: string, status: RecordingStatus): Promise<void>;

  /** Session bookmarks: started / paused / resumed / stopped, in the order they happened. */
  addRecordingEvent(event: RecordingEvent): Promise<void>;
  /** A recording's timeline in order; `only` limits it to those events (e.g. the start/pause/resume/stop markers). */
  listRecordingEvents(
    recordingId: string,
    only?: readonly RecordingEventName[],
  ): Promise<RecordingEvent[]>;

  listTracks(recordingId: string): Promise<RecordingTrack[]>;
  putTrack(track: RecordingTrack): Promise<void>;
  /**
   * Replaces a track's transcript and marks it transcribed, atomically: a crash leaves either the
   * old state or the complete new one, never half a transcript. Throws for a private track.
   */
  saveTrackTranscript(trackId: string, segments: Segment[], now: number): Promise<void>;
  /** Transcripts of every **non-private** track that has been transcribed. */
  listTranscripts(recordingId: string): Promise<TrackTranscript[]>;

  /** Most recent recordings first, for the Admin CLI. */
  listRecordings(limit: number): Promise<Recording[]>;
  /**
   * Clears a recording's results so the next job redoes them: always the summaries, and with
   * `transcripts` the transcripts too (every track becomes untranscribed). Raw audio is untouched.
   */
  resetForReprocess(recordingId: string, options: { transcripts: boolean }): Promise<void>;

  /**
   * Tells the campaign's members that a recording's summary is ready: one stored notification each,
   * delivered live if they are connected and in their next snapshot if not. Safe to call twice.
   */
  notifySummaryReady(recordingId: string, at: number): Promise<void>;
  /**
   * Tells the campaign's DM that a session could not be processed and that later sessions of the table wait for it
   * (second review, 2026-12-12: until then only the history list said "processing failed"). Optional for fakes.
   */
  notifyProcessingFailed?(recordingId: string, at: number): Promise<void>;

  // --- Reading history (the records API) ---
  /** A campaign's recordings, newest first. */
  listRecordingsForCampaign(campaignId: string): Promise<Recording[]>;
  listSummaries(recordingId: string): Promise<StoredSummary[]>;
  /**
   * Every summary of these sessions in one read, for a list: `text` is only the opening {@link SUMMARY_HEAD_CHARS}
   * characters (enough for a tale's title), never the whole text. Same order per session as `listSummaries`.
   */
  listSummaryHeads(recordingIds: string[]): Promise<StoredSummary[]>;
  /** Per session, how many audio tracks it has and how many of them were purged (sessions with none are left out). */
  countTrackAudio(recordingIds: string[]): Promise<Map<string, { tracks: number; purged: number }>>;
  /** Removes a recording and everything derived from it (tracks, transcripts, summaries, jobs). */
  deleteRecording(recordingId: string): Promise<void>;
  /**
   * Full-text search over one campaign's summaries and, with `includeTranscript`, what was said and typed.
   * Private tracks are never searched, and DM-only summaries (the scribe's notes among them) only when
   * `includeDmOnly` is set.
   */
  search(
    campaignId: string,
    query: string,
    options: { includeDmOnly: boolean; includeTranscript: boolean; limit: number },
  ): Promise<SearchHit[]>;

  getSummary(
    recordingId: string,
    kind: string,
    subject: string,
  ): Promise<StoredSummary | undefined>;
  putSummary(summary: StoredSummary): Promise<void>;

  /**
   * A chapter's scribe's notes, cached only so a job that dies partway through a long, many-chapter
   * recording resumes from the chapter it reached instead of chapter one every time (0.6.5 interim
   * reliability fix). Separate from `summaries`: a half-finished chapter must never be visible through
   * the records API, where only the complete, combined notes (`getSummary(id, 'notes', '')`) are.
   */
  getChapterNotesCache(recordingId: string, subject: string): Promise<string | undefined>;
  putChapterNotesCache(recordingId: string, subject: string, text: string): Promise<void>;

  /**
   * The notes for the pieces of a stretch that have already been read (0.8.5), oldest piece first. The chapter cache
   * above saves a chapter only when the whole chapter is done, so a session with no pause and no scene had no
   * checkpoint at all; these are finer grained, saved as each piece of transcript is read. Scratch, like the chapter
   * cache: never served through the records API, and cascades with the recording.
   */
  listNotesChunks(recordingId: string, unit: string): Promise<StoredNotesChunk[]>;
  putNotesChunk(recordingId: string, unit: string, chunk: StoredNotesChunk): Promise<void>;
  /** Drops every saved piece for a recording (a reprocess does the same, in `resetForReprocess`). */
  deleteNotesChunks(recordingId: string): Promise<void>;

  /** Notes that a track's audio file has been deleted. */
  markTrackPurged(trackId: string, at: number): Promise<void>;
  /**
   * Processed recordings that stopped before `stoppedBefore` and still have audio on disk: what the
   * retention sweep may purge. Newest last; at most `limit`.
   */
  listPurgeableRecordings(stoppedBefore: number, limit: number): Promise<Recording[]>;

  /** Notes (once) that the campaign's DM was warned about this recording's audio. */
  markAudioNotice(recordingId: string, at: number): Promise<void>;
  /**
   * Tells the campaign's DM, with one stored notification, that the recording's raw audio will be deleted
   * on `purgeAt` unless they delete it themselves sooner.
   */
  notifyAudioPurgeSoon(recordingId: string, purgeAt: number, at: number): Promise<void>;

  /**
   * The names this campaign uses, for Whisper's prompt and the corrections (Stage 12): the Game Master's approved
   * glossary (with aliases) first, then characters, players, the Game Master's scene names, handout and loot titles.
   */
  campaignVocabulary(campaignId: string): Promise<VocabularyTerm[]>;
  /** The campaign's chosen storyteller (`campaigns.bard`); the Tavern Bard when the campaign is gone. */
  campaignBard(campaignId: string): Promise<BardId>;
  /** The Game Master's notes page, as written (empty when there is none). Only the Chronicler and the Tipsy Minstrel may read it. */
  gmNotes(campaignId: string): Promise<string>;
  /** Until when a DM is searching with Recall (0.8.0): local AI work gives way until then. */
  recallActiveUntil(): Promise<number>;
  /** The campaign's memory (Stage 12 F), every entry. */
  listMemory(campaignId: string): Promise<MemoryEntry[]>;
  /** Every relation between the campaign's entries (0.8.2), for the ranked package. */
  listMemoryRelations(campaignId: string): Promise<StoredRelation[]>;
  /** Removes the entries whose name or an alias is `name` (any case); how many went. For `vtt-admin memory forget`. */
  forgetMemory(campaignId: string, name: string): Promise<number>;
  /** Whether this recording has already taught the memory (so a retry or a reprocess does not count a session twice). */
  memoryApplied(recordingId: string): Promise<boolean>;
  /**
   * Saves new and changed entries (and the relations between entries, one fact per pair, by name; one naming an entry
   * that is not there is dropped, and the near-miss names waiting for the DM) and marks the recording as applied, in one step. `false`, and nothing saved, when it
   * was already applied. Saving zero entries still marks it.
   */
  saveMemory(
    campaignId: string,
    recordingId: string,
    entries: readonly MemoryEntry[],
    now: number,
    extras?: { relations?: readonly MemoryRelation[]; suggestions?: readonly MemorySuggestion[] },
  ): Promise<boolean>;
  /**
   * What the DM opened in Recall that memory has not taken in yet (0.8.2): the marks' ids; the entries opened; and the
   * passages opened that no entry yet names, if a table could read them (a DM-only passage is never handed on), each
   * cut to a short text. Nothing changes until {@link promoteRecallMarks}.
   */
  pendingRecallMarks(campaignId: string): Promise<PendingRecallMarks>;
  /** Marks these as taken in, once: each opened entry counts as recalled (`times_recalled`) as often as it was opened. */
  promoteRecallMarks(markIds: readonly string[], now: number): Promise<void>;
  /** Adds what a job used of Claude to the job's total (`vtt-admin jobs list` shows it). */
  addJobUsage(jobId: string, usage: LlmUsage): Promise<void>;
  /** Notes which models a job used (`vtt-admin jobs list` and `status` show them); the latest attempt's answer replaces the last. */
  setJobModels(jobId: string, models: JobModels): Promise<void>;
  campaignName(campaignId: string): Promise<string | undefined>;
  /**
   * The campaign's Game Master: the account's id and display name. The prompts name the GM from this, never from a line
   * the DM typed as a character with `/npc` — that line is recorded under the character's name (2026-12-14). Undefined
   * when the campaign has no DM (an archived campaign whose DM left), and the caller falls back to the old guess.
   */
  campaignDm(campaignId: string): Promise<{ id: string; name: string } | undefined>;
  /** Account ids of the campaign's players (every member but the DM): who gets a character summary. */
  playerIds(campaignId: string): Promise<string[]>;
  getAiSettings(): Promise<AiSettings>;
  /**
   * Whether any table is recording right now (started, not stopped, and started within the last 12 hours, so a
   * recording left open by a crash cannot hold processing back for ever).
   */
  anyRecordingLive(now: number): Promise<boolean>;
  /**
   * The backend's online-user count, mirrored into Postgres (`instance_runtime`) so the worker can
   * read it without depending on Valkey or the backend process. A disposable, best-effort signal —
   * never presence's own source of truth. A genuine read failure should throw, so the caller (the
   * activity governor) decides the fail-safe direction.
   */
  onlineUserCount(): Promise<number>;
}

/** How much of each summary {@link RecordsStore.listSummaryHeads} returns: a tale's title line fits easily. */
export const SUMMARY_HEAD_CHARS = 400;
