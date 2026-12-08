import {
  mergeHybrid,
  RECALL_MAX_ENTRIES,
  RECALL_MAX_PASSAGES,
  RECALL_MIN_QUERY,
  type Embedder,
  type Passage,
  type PassageStore,
} from '@vtt-chat-app/ai';
import type {
  AiSettings,
  RecallContext,
  RecallPassage,
  RecallResult,
  RecallSessions,
} from '@vtt-chat-app/shared';

import type { User } from '../../types/index.js';
import { DomainError } from '../errors.js';
import type { Store } from '../store/store.js';
import type { RecallRecording, RecallStore } from './recallStore.js';

/**
 * Recall (0.8.0, protocol 6 rows 1–2): the DM's mid-session search over everything the campaign holds. Search only —
 * no model writes an answer — so it is instant on a CPU-only server. Design:
 * docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md ("Recall: the DM's search").
 */
export interface RecallServiceDeps {
  store: Store;
  passages: PassageStore;
  recall: RecallStore;
  /** Always the server's own Ollama (searching must not depend on another machine being awake). */
  embedder: Embedder;
  settings: () => Promise<AiSettings>;
  now?: () => number;
  log?: (message: string) => void;
}

/** How long one search counts as "a DM is searching", for the worker to give way (row 6). */
export const RECALL_ACTIVE_MS = 120_000;
/** Keep the embedding model loaded this long after a search or a DM's arrival: a cold model costs 1–2 s. */
export const RECALL_KEEP_ALIVE = '30m';
const MAX_ENTRY_SESSIONS = 5;
const SNIPPET_FALLBACK_CHARS = 200;

export class RecallService {
  private readonly now: () => number;
  private readonly log: (message: string) => void;

  constructor(private readonly deps: RecallServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => undefined);
  }

  async search(
    user: User,
    campaignId: string,
    q: string,
    sessions: RecallSessions,
  ): Promise<RecallResult> {
    const settings = await this.allowed(user, campaignId);
    const model = settings.recall.model;
    const state =
      (await this.deps.recall.indexedModel(campaignId)) === model ? 'ready' : 'learning';
    const text = q.trim();
    if ([...text].length < RECALL_MIN_QUERY) return { state, entries: [], passages: [] };

    await this.deps.recall.setActiveUntil(this.now() + RECALL_ACTIVE_MS);
    let vector: number[] | null = null;
    try {
      vector = await this.deps.embedder.embedQuery(text, { keepAlive: RECALL_KEEP_ALIVE });
    } catch (error) {
      // The model is restarting or unreachable: answer by words, in the same shape (never a 500).
      this.log(`recall: searching by words only for now: ${String(error)}`);
    }

    const recordings = await this.deps.recall.recordings(campaignId);
    const numbers = new Map(recordings.map((r, i) => [r.id, i + 1]));
    const filter = this.sessionFilter(sessions, recordings, numbers);
    const lists = await this.deps.passages.hybrid(campaignId, text, vector, model, filter);
    const merged = mergeHybrid(lists, RECALL_MAX_PASSAGES);
    // Marks only where the words are: a passage found by meaning shows its opening, unmarked.
    const found = [
      ...(await this.deps.passages.get(merged.words, text)).map((p) => view(p, 'words')),
      ...(await this.deps.passages.get(merged.related)).map((p) => view(p, 'meaning')),
    ];

    const rows = await this.deps.recall.searchEntries(campaignId, text, vector, RECALL_MAX_ENTRIES);
    const entries = [];
    for (const e of rows)
      entries.push({
        id: e.id,
        kind: e.kind,
        name: e.name,
        gist: e.gist,
        sessions: await this.sessionsOf(campaignId, e.name, model, numbers),
      });
    return { state, entries, passages: found };
  }

  async context(user: User, campaignId: string, passageId: string): Promise<RecallContext> {
    await this.allowed(user, campaignId);
    const c = await this.deps.passages.context(passageId).catch(() => undefined);
    if (!c || c.passage.campaignId !== campaignId) throw new DomainError('not_found');
    // Opened, the passage reads in full (a search snippet is only its first lines or the words around a match).
    const passage = { ...view(c.passage, 'words'), snippet: c.passage.text };
    return { passage, before: c.before, after: c.after };
  }

  /** The DM opened a result: the next processing job folds it into memory (0.8.1). */
  async mark(
    user: User,
    campaignId: string,
    target: { passageId: string } | { entryId: string },
  ): Promise<void> {
    await this.allowed(user, campaignId);
    if ('passageId' in target) {
      const [p] = await this.deps.passages.get([target.passageId]).catch(() => []);
      if (!p || p.campaignId !== campaignId) throw new DomainError('not_found');
    } else if (!(await this.deps.recall.entryInCampaign(campaignId, target.entryId))) {
      throw new DomainError('not_found');
    }
    const live = (await this.deps.recall.recordings(campaignId)).find(
      (r) => r.status === 'recording',
    );
    const at = this.now();
    await this.deps.recall.addMark({
      campaignId,
      dmUserId: user.id,
      ...target,
      day: new Date(at).toISOString().slice(0, 10),
      openedAt: at,
      recordingId: live?.id ?? null,
    });
  }

  /** Row 3: what the DM's app shows (no tray item when off; a quiet "still learning" note meanwhile). */
  async state(campaignId: string): Promise<'off' | 'learning' | 'ready'> {
    const settings = await this.deps.settings();
    if (!settings.recall.enabled) return 'off';
    if ((await this.deps.recall.indexedModel(campaignId)) !== settings.recall.model)
      return 'learning';
    return (await this.deps.recall.indexJobActive(campaignId)) ? 'learning' : 'ready';
  }

  /** A DM joined a table: load the embedding model now, so their first search is not the slow, cold one. */
  async warmUp(campaignId: string): Promise<void> {
    try {
      const settings = await this.deps.settings();
      if (!settings.recall.enabled) return;
      if ((await this.deps.recall.indexedModel(campaignId)) !== settings.recall.model) return;
      await this.deps.embedder.embedQuery('warm up', { keepAlive: RECALL_KEEP_ALIVE });
    } catch (error) {
      this.log(`recall: warm-up skipped: ${String(error)}`);
    }
  }

  private async allowed(user: User, campaignId: string): Promise<AiSettings> {
    const m = await this.deps.store.getMembership(campaignId, user.id);
    if (!m || m.role !== 'dm') throw new DomainError('forbidden', 'Recall is the DM’s');
    const settings = await this.deps.settings();
    if (!settings.recall.enabled)
      throw new DomainError('recall_off', 'Recall is switched off on this server');
    return settings;
  }

  private sessionFilter(
    sessions: RecallSessions,
    recordings: RecallRecording[],
    numbers: Map<string, number>,
  ): { recordingIds?: string[] } {
    if (sessions === 'all') return {};
    if (sessions === 'last3' || sessions === 'last10')
      return { recordingIds: recordings.slice(sessions === 'last3' ? -3 : -10).map((r) => r.id) };
    if (numbers.has(sessions)) return { recordingIds: [sessions] };
    throw new DomainError('invalid_input', 'no such session');
  }

  /** The sessions an entry's name was found in, newest first. */
  private async sessionsOf(
    campaignId: string,
    name: string,
    model: string,
    numbers: Map<string, number>,
  ) {
    const lists = await this.deps.passages.hybrid(campaignId, name, null, model, {});
    const ids = new Set(
      (await this.deps.passages.get(lists.text))
        .map((p) => p.recordingId)
        .filter((id): id is string => id !== null && numbers.has(id)),
    );
    return [...ids]
      .map((recordingId) => ({ recordingId, number: numbers.get(recordingId)! }))
      .sort((a, b) => b.number - a.number)
      .slice(0, MAX_ENTRY_SESSIONS);
  }
}

const view = (p: Passage, match: RecallPassage['match']): RecallPassage => ({
  id: p.id,
  source: p.source,
  label: p.label,
  recordingId: p.recordingId,
  atMs: p.atMs,
  ref: p.ref,
  mediaId: p.mediaId,
  page: p.page,
  snippet: p.snippet ?? p.text.slice(0, SNIPPET_FALLBACK_CHARS),
  match,
});
