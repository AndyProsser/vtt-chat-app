import { mergeHybrid, type Embedder, type Passage, type PassageStore } from '@vtt-chat-app/ai';
import type { AiSettings } from '@vtt-chat-app/shared';

import type { RecallStore } from '../recall/recallStore.js';

/**
 * The one search over a campaign's text (0.8.2, phase 1). Recall, History search and (later) the handouts and glossary
 * all ask it, so the same words find the same things everywhere. It owns three decisions and nothing else:
 *
 * 1. **Who may read what.** A `member` finds only passages whose audience is `members` (a tale, a handout shared with
 *    the party); the DM finds everything. The filter is applied in the query, before ranking, so a player's search can
 *    neither return nor rank a DM-only passage. (A `table` visibility is not enough: the transcript is `table` and is
 *    the DM's alone.)
 * 2. **How it matches.** Rare words first (full-text, always: it needs no model), then a few found by meaning alone when
 *    the embedding model is on and the campaign was indexed with it.
 * 3. **Quiet.** Embedding a query is the only costly step; it asks the worker's local AI to give way while it runs.
 *
 * What a surface does with the results (cards, marks, a session filter, the shape of a History hit) is the surface's.
 */
export interface CampaignSearchDeps {
  passages: PassageStore;
  recall: Pick<RecallStore, 'indexedModel' | 'setActiveUntil'>;
  /** Always the server's own Ollama (searching must not depend on another machine being awake). */
  embedder: Embedder;
  settings: () => Promise<AiSettings>;
  now?: () => number;
  log?: (message: string) => void;
}

/** How long one search counts as "someone is searching", for the worker to give way. */
export const SEARCH_ACTIVE_MS = 120_000;
/** Keep the embedding model loaded this long after a search or a DM's arrival: a cold model costs 1–2 s. */
export const SEARCH_KEEP_ALIVE = '30m';

export interface FindQuery {
  campaignId: string;
  viewer: 'dm' | 'member';
  q: string;
  /** Only these sessions (passages that belong to no session always count). */
  recordingIds?: string[];
  /** The most words matches to return. */
  limit?: number;
}

export interface Found {
  /** Passages that hold the query's words, best first, each with its marked snippet. */
  words: Passage[];
  /** A few found by meaning alone, unmarked. Empty when meaning search is off or unavailable. */
  related: Passage[];
  /** Whether meaning search took part in this answer. */
  meaning: boolean;
  /** The embedded query, for a surface that also searches by meaning elsewhere (Recall's entry cards). */
  vector: number[] | null;
}

export class CampaignSearch {
  private readonly now: () => number;
  private readonly log: (message: string) => void;

  constructor(private readonly deps: CampaignSearchDeps) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => undefined);
  }

  async find(query: FindQuery): Promise<Found> {
    const text = query.q.trim();
    const settings = await this.deps.settings();
    const model = settings.recall.model;
    // Vectors only compare with vectors from the same model: a campaign still being re-embedded searches by words.
    const useMeaning =
      settings.recall.enabled && (await this.deps.recall.indexedModel(query.campaignId)) === model;
    let vector: number[] | null = null;
    if (useMeaning) {
      await this.deps.recall.setActiveUntil(this.now() + SEARCH_ACTIVE_MS);
      try {
        vector = await this.deps.embedder.embedQuery(text, { keepAlive: SEARCH_KEEP_ALIVE });
      } catch (error) {
        // The model is restarting or unreachable: answer by words, in the same shape (never a 500).
        this.log(`search: by words only for now: ${String(error)}`);
      }
    }
    const lists = await this.deps.passages.hybrid(query.campaignId, text, vector, model, {
      ...(query.recordingIds ? { recordingIds: query.recordingIds } : {}),
      ...(query.viewer === 'member' ? { audience: 'members' as const } : {}),
    });
    const merged = mergeHybrid(lists, query.limit);
    // Marks only where the words are: a passage found by meaning shows its opening, unmarked.
    return {
      words: await this.deps.passages.get(merged.words, text),
      related: await this.deps.passages.get(merged.related),
      meaning: vector !== null,
      vector,
    };
  }
}
