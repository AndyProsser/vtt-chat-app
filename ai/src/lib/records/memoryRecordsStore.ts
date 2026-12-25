import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_BARD,
  type AiSettings,
  type BardId,
  type StateHistory,
} from '@vtt-chat-app/shared';

import type { LlmUsage } from '../../consts/claude.js';
import type { MemoryEntry, MemoryRelation, MemorySuggestion, StoredRelation } from '../memory.js';
import { keyOf, namesOf } from '../names.js';
import type { VocabularyTerm } from '../vocabulary.js';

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
import {
  RECALL_MARK_MAX_PASSAGES,
  SUMMARY_HEAD_CHARS,
  type PendingRecallMarks,
  type RecordsStore,
} from './recordsStore.js';

/** In-memory {@link RecordsStore} for tests and dry runs. */
export class MemoryRecordsStore implements RecordsStore {
  recordings = new Map<string, Recording>();
  tracks = new Map<string, RecordingTrack>();
  segments = new Map<string, Segment[]>();
  summaries = new Map<string, StoredSummary>();
  campaigns = new Map<string, string>();
  aiSettings: AiSettings = DEFAULT_AI_SETTINGS;
  stateHistories = new Map<string, StateHistory[]>();
  characterStates = async (recordingId: string) =>
    structuredClone(this.stateHistories.get(recordingId) ?? []);

  getRecording = async (id: string) => this.recordings.get(id);
  putRecording = async (r: Recording) => void this.recordings.set(r.id, { ...r });
  setRecordingStatus = async (id: string, status: RecordingStatus) => {
    const r = this.recordings.get(id);
    if (r) r.status = status;
  };

  events: RecordingEvent[] = [];
  /** Recordings whose members were told the summary is ready. */
  notified: string[] = [];
  audioPurgeNotices: { recordingId: string; purgeAt: number }[] = [];
  markAudioNotice = async (recordingId: string, at: number) => {
    const r = this.recordings.get(recordingId);
    if (r && (r.audioNoticeAt ?? null) === null) r.audioNoticeAt = at;
  };
  notifyAudioPurgeSoon = async (recordingId: string, purgeAt: number) =>
    void this.audioPurgeNotices.push({ recordingId, purgeAt });
  notifySummaryReady = async (recordingId: string) => void this.notified.push(recordingId);
  readonly failedNotified: string[] = [];
  notifyProcessingFailed = async (recordingId: string) =>
    void this.failedNotified.push(recordingId);
  addRecordingEvent = async (e: RecordingEvent) => void this.events.push({ ...e });
  listRecordingEvents = async (recordingId: string, only?: readonly RecordingEventName[]) =>
    this.events
      .filter((e) => e.recordingId === recordingId && (!only || only.includes(e.event)))
      .map((e) => ({ ...e }));

  markTrackPurged = async (trackId: string, at: number) => {
    const track = this.tracks.get(trackId);
    if (track) track.purgedAt = at;
  };
  listPurgeableRecordings = async (stoppedBefore: number, limit: number) =>
    [...this.recordings.values()]
      .filter(
        (r) =>
          r.status === 'processed' &&
          r.stoppedAt !== null &&
          r.stoppedAt < stoppedBefore &&
          [...this.tracks.values()].some(
            (t) => t.recordingId === r.id && (t.purgedAt ?? null) === null,
          ),
      )
      .sort((a, b) => (a.stoppedAt ?? 0) - (b.stoppedAt ?? 0))
      .slice(0, limit);

  listTracks = async (recordingId: string) =>
    [...this.tracks.values()].filter((t) => t.recordingId === recordingId);
  putTrack = async (t: RecordingTrack) => void this.tracks.set(t.id, { ...t });

  saveTrackTranscript = async (trackId: string, segments: Segment[], now: number) => {
    const track = this.tracks.get(trackId);
    if (!track) throw new Error(`no track ${trackId}`);
    if (track.private) throw new Error(`track ${trackId} is private and must never be transcribed`);
    this.segments.set(
      trackId,
      segments.map((s) => ({ ...s })),
    );
    track.transcribedAt = now;
  };

  listTranscripts = async (recordingId: string): Promise<TrackTranscript[]> =>
    [...this.tracks.values()]
      .filter((t) => t.recordingId === recordingId && !t.private && t.transcribedAt !== null)
      .map((t) => ({
        speaker: { id: t.speakerId, name: t.speakerName },
        startOffsetMs: t.startOffsetMs,
        segments: this.segments.get(t.id) ?? [],
      }));

  listRecordings = async (limit: number) =>
    [...this.recordings.values()]
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, limit)
      .map((r) => ({ ...r }));

  resetForReprocess = async (recordingId: string, options: { transcripts: boolean }) => {
    for (const key of [...this.summaries.keys()]) {
      if (key.startsWith(`${recordingId}|`)) this.summaries.delete(key);
    }
    // As in Postgres: a reprocess asks for the work again, so the saved notes go with the summaries.
    for (const key of [...this.chapterNotesCache.keys()]) {
      if (key.startsWith(`${recordingId}|`)) this.chapterNotesCache.delete(key);
    }
    await this.deleteNotesChunks(recordingId);
    if (!options.transcripts) return;
    for (const t of this.tracks.values()) {
      if (t.recordingId !== recordingId) continue;
      this.segments.delete(t.id);
      t.transcribedAt = null;
    }
  };

  listRecordingsForCampaign = async (campaignId: string) =>
    [...this.recordings.values()]
      .filter((r) => r.campaignId === campaignId)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((r) => ({ ...r }));

  listSummaries = async (recordingId: string) =>
    [...this.summaries.values()]
      .filter((s) => s.recordingId === recordingId)
      .map((s) => ({ ...s }));

  listSummaryHeads = async (recordingIds: string[]) => {
    const ids = new Set(recordingIds);
    return [...this.summaries.values()]
      .filter((s) => ids.has(s.recordingId))
      .map((s) => ({ ...s, text: s.text.replace(/^\s+/, '').slice(0, SUMMARY_HEAD_CHARS) }));
  };

  countTrackAudio = async (recordingIds: string[]) => {
    const ids = new Set(recordingIds);
    const out = new Map<string, { tracks: number; purged: number }>();
    for (const t of this.tracks.values()) {
      if (!ids.has(t.recordingId)) continue;
      const c = out.get(t.recordingId) ?? { tracks: 0, purged: 0 };
      c.tracks += 1;
      if ((t.purgedAt ?? null) !== null) c.purged += 1;
      out.set(t.recordingId, c);
    }
    return out;
  };

  deleteRecording = async (recordingId: string) => {
    this.recordings.delete(recordingId);
    for (const [id, t] of [...this.tracks]) {
      if (t.recordingId !== recordingId) continue;
      this.tracks.delete(id);
      this.segments.delete(id);
    }
    for (const key of [...this.summaries.keys()]) {
      if (key.startsWith(`${recordingId}|`)) this.summaries.delete(key);
    }
    for (const key of [...this.chapterNotesCache.keys()]) {
      if (key.startsWith(`${recordingId}|`)) this.chapterNotesCache.delete(key);
    }
    await this.deleteNotesChunks(recordingId);
    this.events = this.events.filter((e) => e.recordingId !== recordingId);
  };

  search = async (
    campaignId: string,
    query: string,
    options: { includeDmOnly: boolean; includeTranscript: boolean; limit: number },
  ): Promise<SearchHit[]> => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (text: string): boolean => {
      const lower = text.toLowerCase();
      return terms.length > 0 && terms.every((t) => lower.includes(t));
    };
    const hits: SearchHit[] = [];
    for (const r of this.recordings.values()) {
      if (r.campaignId !== campaignId) continue;
      for (const t of this.tracks.values()) {
        if (!options.includeTranscript || t.recordingId !== r.id || t.private) continue;
        for (const s of this.segments.get(t.id) ?? []) {
          if (matches(s.text)) {
            hits.push({
              recordingId: r.id,
              source: 'transcript',
              speakerName: t.speakerName,
              atMs: t.startOffsetMs + s.startMs,
              snippet: s.text,
            });
          }
        }
      }
      for (const e of this.events) {
        const d = e.detail;
        if (!options.includeTranscript || e.recordingId !== r.id || e.event !== 'chat' || !d)
          continue;
        if (d.to !== undefined || d.recipientId !== undefined) continue; // never a whisper
        if (d.kind === 'ooc') continue; // never out of character
        if (typeof d.text === 'string' && matches(d.text)) {
          hits.push({
            recordingId: r.id,
            source: 'chat',
            speakerName: String(d.senderName ?? 'Someone'),
            atMs: Math.max(0, e.at - r.startedAt),
            snippet: d.text,
          });
        }
      }
      for (const s of this.summaries.values()) {
        if (s.recordingId !== r.id || (s.visibility === 'dm' && !options.includeDmOnly)) continue;
        if (matches(s.text)) {
          hits.push({
            recordingId: r.id,
            source: 'summary',
            kind: s.kind,
            snippet: s.text.slice(0, 200),
          });
        }
      }
    }
    return hits.slice(0, options.limit);
  };

  private key = (recordingId: string, kind: string, subject: string) =>
    `${recordingId}|${kind}|${subject}`;
  getSummary = async (recordingId: string, kind: string, subject: string) =>
    this.summaries.get(this.key(recordingId, kind, subject));
  putSummary = async (s: StoredSummary) =>
    void this.summaries.set(this.key(s.recordingId, s.kind, s.subject), { ...s });

  chapterNotesCache = new Map<string, string>();
  getChapterNotesCache = async (recordingId: string, subject: string) =>
    this.chapterNotesCache.get(`${recordingId}|${subject}`);
  putChapterNotesCache = async (recordingId: string, subject: string, text: string) =>
    void this.chapterNotesCache.set(`${recordingId}|${subject}`, text);

  notesChunks = new Map<string, { hash: string; notes: string }>();
  listNotesChunks = async (recordingId: string, unit: string) =>
    [...this.notesChunks.entries()]
      .filter(([key]) => key.startsWith(`${recordingId}|${unit}|`))
      .map(([key, chunk]) => ({ index: Number(key.slice(key.lastIndexOf('|') + 1)), ...chunk }))
      .sort((a, b) => a.index - b.index);
  putNotesChunk = async (
    recordingId: string,
    unit: string,
    chunk: { index: number; hash: string; notes: string },
  ) =>
    void this.notesChunks.set(`${recordingId}|${unit}|${chunk.index}`, {
      hash: chunk.hash,
      notes: chunk.notes,
    });
  deleteNotesChunks = async (recordingId: string) => {
    for (const key of [...this.notesChunks.keys()]) {
      if (key.startsWith(`${recordingId}|`)) this.notesChunks.delete(key);
    }
  };

  bards = new Map<string, BardId>();
  notesOf = new Map<string, string>();
  campaignBard = async (campaignId: string): Promise<BardId> =>
    this.bards.get(campaignId) ?? DEFAULT_BARD;
  gmNotes = async (campaignId: string) => this.notesOf.get(campaignId) ?? '';
  /** Until when a DM is searching (test-facing). */
  recallUntil = 0;
  recallActiveUntil = async () => this.recallUntil;
  memory = new Map<string, MemoryEntry[]>();
  appliedMemory = new Set<string>();
  listMemory = async (campaignId: string) =>
    (this.memory.get(campaignId) ?? []).map((e) => ({ ...e }));
  listMemoryRelations = async (campaignId: string): Promise<StoredRelation[]> =>
    [...(this.relations.get(campaignId)?.entries() ?? [])].map(([pair, r]) => {
      const [fromId, toId] = pair.split('|') as [string, string];
      return { fromId, toId, fact: r.fact, ...(r.fromNotes ? { fromNotes: true } : {}) };
    });
  forgetMemory = async (campaignId: string, name: string): Promise<number> => {
    const key = name.trim().toLowerCase();
    const all = this.memory.get(campaignId) ?? [];
    const kept = all.filter(
      (e) => e.dmOwned || ![e.name, ...e.aliases].some((n) => n.trim().toLowerCase() === key),
    );
    this.memory.set(campaignId, kept);
    return all.length - kept.length;
  };
  /** What the DM opened in Recall (test-facing); `passage` is the text a table could read, if any. */
  recallMarks: {
    id: string;
    campaignId: string;
    entryId?: string;
    passage?: { id: string; label: string; text: string };
    promotedAt?: number;
  }[] = [];
  /** How often each entry was recalled (test-facing). */
  timesRecalled = new Map<string, number>();
  pendingRecallMarks = async (campaignId: string): Promise<PendingRecallMarks> => {
    const open = this.recallMarks.filter(
      (m) => m.campaignId === campaignId && m.promotedAt === undefined,
    );
    return {
      markIds: open.map((m) => m.id),
      entryIds: [...new Set(open.flatMap((m) => (m.entryId ? [m.entryId] : [])))],
      passages: open
        .flatMap((m) => (m.passage ? [m.passage] : []))
        .slice(0, RECALL_MARK_MAX_PASSAGES),
    };
  };
  promoteRecallMarks = async (markIds: readonly string[], now: number): Promise<void> => {
    for (const m of this.recallMarks) {
      if (!markIds.includes(m.id) || m.promotedAt !== undefined) continue;
      m.promotedAt = now;
      if (m.entryId)
        this.timesRecalled.set(m.entryId, (this.timesRecalled.get(m.entryId) ?? 0) + 1);
    }
  };
  /** Near-miss names waiting for the DM (test-facing). */
  suggestions: (MemorySuggestion & {
    campaignId: string;
    status: 'open' | 'dismissed' | 'accepted';
  })[] = [];
  /** Relations by campaign, keyed by the ordered pair of entry ids (test-facing). */
  relations = new Map<string, Map<string, MemoryRelation & { fromNotes?: boolean }>>();
  memoryApplied = async (recordingId: string) => this.appliedMemory.has(recordingId);
  saveMemory = async (
    campaignId: string,
    recordingId: string,
    entries: readonly MemoryEntry[],
    _now: number,
    extras: {
      relations?: readonly MemoryRelation[];
      suggestions?: readonly MemorySuggestion[];
    } = {},
  ): Promise<boolean> => {
    const relations = extras.relations ?? [];
    if (this.appliedMemory.has(recordingId)) return false;
    const all = new Map((this.memory.get(campaignId) ?? []).map((e) => [e.id, e]));
    for (const e of entries) {
      const was = all.get(e.id);
      // As in Postgres: a DM-owned entry keeps its words, whatever the caller sent.
      all.set(
        e.id,
        was?.dmOwned
          ? {
              ...e,
              name: was.name,
              aliases: was.aliases,
              gist: was.gist,
              dmOwned: true,
              ...((e.proposedGist ?? was.proposedGist)
                ? { proposedGist: e.proposedGist ?? was.proposedGist }
                : {}),
            }
          : { ...e },
      );
    }
    this.memory.set(campaignId, [...all.values()]);
    // As in Postgres: ends found by name or alias, one fact per ordered pair, a relation to nothing dropped.
    const find = (name: string) => [...all.values()].find((e) => namesOf(e).includes(keyOf(name)));
    const kept = this.relations.get(campaignId) ?? new Map<string, MemoryRelation>();
    for (const r of relations) {
      const from = find(r.from);
      const to = find(r.to);
      if (from && to && from.id !== to.id) kept.set(`${from.id}|${to.id}`, { ...r });
    }
    this.relations.set(campaignId, kept);
    for (const x of extras.suggestions ?? [])
      if (!this.suggestions.some((o) => o.entryId === x.entryId && keyOf(o.name) === keyOf(x.name)))
        this.suggestions.push({ ...x, campaignId, status: 'open' });
    this.appliedMemory.add(recordingId);
    return true;
  };
  /** Which models each job used (test-facing). */
  jobModels = new Map<string, JobModels>();
  setJobModels = async (jobId: string, models: JobModels): Promise<void> => {
    this.jobModels.set(jobId, models);
  };
  /** What each job used of Claude (test-facing). */
  jobUsage = new Map<string, LlmUsage>();
  addJobUsage = async (jobId: string, usage: LlmUsage): Promise<void> => {
    const before = this.jobUsage.get(jobId);
    this.jobUsage.set(jobId, {
      model: usage.model,
      inputTokens: (before?.inputTokens ?? 0) + usage.inputTokens,
      outputTokens: (before?.outputTokens ?? 0) + usage.outputTokens,
      calls: (before?.calls ?? 0) + usage.calls,
      ...(usage.costUsd !== undefined || before?.costUsd !== undefined
        ? { costUsd: (before?.costUsd ?? 0) + (usage.costUsd ?? 0) }
        : {}),
    });
  };
  vocabulary = new Map<string, VocabularyTerm[]>();
  campaignVocabulary = async (campaignId: string) => this.vocabulary.get(campaignId) ?? [];
  campaignName = async (campaignId: string) => this.campaigns.get(campaignId);
  /** Players per campaign (everyone but the DM). */
  players = new Map<string, string[]>();
  playerIds = async (campaignId: string) => [...(this.players.get(campaignId) ?? [])];
  /** The DM per campaign, for the name the prompts call the Game Master (test-facing). */
  dms = new Map<string, { id: string; name: string }>();
  campaignDm = async (campaignId: string) => this.dms.get(campaignId);
  getAiSettings = async () => this.aiSettings;
  anyRecordingLive = async (now: number) =>
    [...this.recordings.values()].some(
      (r) => r.status === 'recording' && r.stoppedAt === null && r.startedAt > now - 12 * 3_600_000,
    );
  onlineUsers = 0;
  onlineUserCount = async () => this.onlineUsers;
}
