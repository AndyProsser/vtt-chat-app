import {
  chatDrafts,
  dmNotesDrafts,
  handoutDrafts,
  loreDrafts,
  termText,
  type Draft,
  type Embedder,
  type PassageScope,
  type PassageStore,
} from '@vtt-chat-app/ai';
import type { AiSettings } from '@vtt-chat-app/shared';

/**
 * Recall's live writes (0.8.0): what changes during play is findable at once, without the worker's queue (one worker,
 * possibly busy for hours, and paused while recording when the operator says so). Each call rebuilds only its own
 * scope, embeds locally, and never throws: an embedding that fails is stored as none (full-text still finds the
 * passage; the next bulk job fills it), and the user's request is never held up or failed by Recall.
 * PDFs are not read here: a change to one queues a whole-campaign job, whose worker reads them.
 */
export interface LiveIndexDeps {
  passages: PassageStore;
  terms: { setTermEmbeddings(rows: { id: string; embedding: number[] }[]): Promise<void> };
  /** The local embedder (searching and live writes always embed locally). */
  embedder: Embedder;
  settings: () => Promise<AiSettings>;
  enqueueCampaign: (campaignId: string) => Promise<void>;
  /** The recording a moment fell in, so a chat line sent during a session knows its session (0.8.2). */
  recordingAt?: (
    campaignId: string,
    at: number,
  ) => Promise<{ id: string; startedAt: number } | undefined>;
  log?: (message: string) => void;
}

export interface LiveChatLine {
  id: string;
  campaignId: string;
  senderName: string;
  recipientId: string | null;
  text: string;
  at: number;
  kind: string;
  speaker?: string;
}

export interface LiveHandout {
  id: string;
  campaignId: string;
  title: string;
  body: string | null;
  tags: string[];
  visibility: 'dm' | 'all' | 'some';
  /** It has a PDF, whose text only the worker can read. */
  hasPdf: boolean;
}

export class LiveIndex {
  private readonly log: (message: string) => void;
  /**
   * The last write queued for each scope (campaign, source, ref). Writes to one scope run one after another, in the
   * order they were made: otherwise a slow embed of "shared with the party" could land after a quick "hidden", or a
   * delete, and leave a stale visibility or a deleted handout behind (security review, 2026-12-05).
   */
  private readonly tails = new Map<string, Promise<void>>();

  constructor(private readonly deps: LiveIndexDeps) {
    this.log = deps.log ?? (() => undefined);
  }

  /** A table line (never a whisper, never a server notice). */
  async chat(line: LiveChatLine): Promise<void> {
    if (line.recipientId !== null || line.kind === 'notice') return;
    const name = line.speaker ?? line.senderName;
    const during = await this.deps.recordingAt?.(line.campaignId, line.at).catch(() => undefined);
    await this.write(line.campaignId, { source: 'chat', ref: line.id }, () =>
      chatDrafts([
        {
          id: line.id,
          at: line.at,
          name,
          text: line.text,
          recordingId: during?.id ?? null,
          atMs: during ? Math.max(0, line.at - during.startedAt) : null,
        },
      ]),
    );
  }

  /** The DM's notes, as saved. `hasPdfs`: their attachments' text is folded back in by a campaign job. */
  async dmNotes(campaignId: string, body: string, hasPdfs: boolean): Promise<void> {
    await this.write(campaignId, { source: 'dm-notes' }, () => dmNotesDrafts(body));
    if (hasPdfs) await this.queue(campaignId);
  }

  async handout(h: LiveHandout): Promise<void> {
    await this.write(h.campaignId, { source: 'handout', ref: h.id }, () =>
      handoutDrafts({ ...h, toParty: h.visibility === 'all' }),
    );
    if (h.hasPdf) await this.queue(h.campaignId);
  }

  /** An applied lore import's text: searchable, the DM's alone. */
  async lore(campaignId: string, importId: string, text: string, title = 'Lore'): Promise<void> {
    await this.write(campaignId, { source: 'lore', ref: importId }, () =>
      loreDrafts(importId, title, text),
    );
  }

  async handoutDeleted(campaignId: string, handoutId: string): Promise<void> {
    await this.write(campaignId, { source: 'handout', ref: handoutId }, () => []);
  }

  /** A glossary entry's embedding, for Recall's cards. */
  async term(t: { id: string; campaignId: string; term: string; aliases: string[]; gist: string }) {
    try {
      if (!(await this.deps.settings()).recall.enabled) return;
      const [embedding] = await this.deps.embedder.embedDocuments([termText(t)]);
      await this.deps.terms.setTermEmbeddings([{ id: t.id, embedding: embedding! }]);
    } catch (error) {
      this.log(`recall: entry ${t.id} not re-embedded (the next index will): ${String(error)}`);
    }
  }

  private write(campaignId: string, scope: PassageScope, drafts: () => Draft[]): Promise<void> {
    const key = `${campaignId}\u0000${scope.source}\u0000${scope.recordingId ?? ''}\u0000${scope.ref ?? ''}`;
    const next = (this.tails.get(key) ?? Promise.resolve()).then(() =>
      this.writeNow(campaignId, scope, drafts),
    );
    this.tails.set(key, next);
    // Forget a scope once its queue drains, so the map never grows.
    void next.then(() => {
      if (this.tails.get(key) === next) this.tails.delete(key);
    });
    return next;
  }

  private async writeNow(
    campaignId: string,
    scope: PassageScope,
    drafts: () => Draft[],
  ): Promise<void> {
    try {
      const settings = await this.deps.settings();
      // The words are findable whether or not Recall is on (History search reads them); vectors only when it is.
      const meaning = settings.recall.enabled;
      const list = drafts();
      let vectors: (number[] | null)[] = list.map(() => null);
      try {
        if (meaning && list.length > 0)
          vectors = await this.deps.embedder.embedDocuments(list.map((d) => d.text));
      } catch (error) {
        this.log(`recall: ${scope.source} stored without an embedding for now: ${String(error)}`);
      }
      await this.deps.passages.replace(
        campaignId,
        scope,
        list.map((d, i) => ({
          ...d,
          campaignId,
          embedding: vectors[i] ?? null,
          model: vectors[i] ? settings.recall.model : null,
        })),
      );
    } catch (error) {
      this.log(`recall: live ${scope.source} index failed: ${String(error)}`);
    }
  }

  private async queue(campaignId: string): Promise<void> {
    await this.deps.enqueueCampaign(campaignId).catch((error: unknown) => {
      this.log(`recall: could not queue campaign ${campaignId}: ${String(error)}`);
    });
  }
}

/** What the services call: the live hooks only (a test double needs nothing else). */
export type RecallLive = Pick<
  LiveIndex,
  'chat' | 'dmNotes' | 'handout' | 'handoutDeleted' | 'term' | 'lore'
>;
