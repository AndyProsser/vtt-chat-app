/**
 * Lore Import's build (0.9.1): reads a campaign's new or changed sources and leaves suggestions for the DM, plus the
 * memory entries it is sure of. Every piece's answer is saved before the next is asked for, so a restart costs one
 * piece; the result is written in one transaction at the end, so a half-finished build leaves nothing behind.
 */
import { createHash } from 'node:crypto';

import { LORE_SECTIONS, readSection, type LoreItemBody } from '@vtt-chat-app/shared';

import { chunkLines } from '../chunk.js';
import type { JobHandler } from '../jobs/worker.js';
import type { Job } from '../../types/index.js';
import {
  buildPiecePrompt,
  parsePieceAnswer,
  splitSource,
  type FoundEntry,
  type PieceResult,
} from './prompt.js';
import { sortEntries } from './sort.js';
import type { LoreBuildStore, NewItem, SourceToRead } from './store.js';

export const LORE_BUILD_JOB = 'lore-build';

/** About 2,000 tokens of material a call: comfortable for a small local model with the prompt and its answer. */
const PIECE_CHARS = 8000;

export type Ask = (prompt: string) => Promise<string>;

export interface LoreBuildDeps {
  store: LoreBuildStore;
  /** The model for one job, from the operator's settings at the time it runs. */
  ask: (job: Job) => Promise<Ask>;
  /** Waits while a table records, when the operator asked for that. */
  gate?: () => Promise<void>;
  pieceChars?: number;
  log?: (message: string) => void;
}

/** The same suggestion from the same material has the same fingerprint, which is how skipped stays skipped. */
export function fingerprint(body: LoreItemBody, sourceHashes: readonly string[]): string {
  // Not `before`: a suggestion is the same suggestion however the notes around it have changed since.
  const what =
    body.kind === 'notes'
      ? [body.kind, body.section, body.after.slice(body.before.length).trim()]
      : [body];
  return createHash('sha256')
    .update(JSON.stringify([what, [...sourceHashes].sort()]))
    .digest('hex');
}

interface Read {
  source: SourceToRead;
  notes: PieceResult['notes'];
  entries: (FoundEntry & { template?: boolean })[];
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

export function createLoreBuildHandler(deps: LoreBuildDeps): JobHandler {
  const { store } = deps;
  const log = deps.log ?? (() => undefined);

  async function work(
    campaignId: string,
    job: Job,
    sources: readonly SourceToRead[],
  ): Promise<boolean> {
    const plans = sources.map((source) => {
      const { template, rest } = splitSource(source.text);
      return {
        source,
        template,
        pieces: rest === '' ? [] : chunkLines(rest.split('\n'), deps.pieceChars ?? PIECE_CHARS),
      };
    });
    const total = plans.reduce((n, p) => n + p.pieces.length, 0);
    let done = 0;
    await store.setBuild(campaignId, { status: 'running', done, total });
    let ask: Ask | undefined;

    const reads: Read[] = [];
    for (const { source, template, pieces } of plans) {
      const read: Read = {
        source,
        notes: template.map((t) => ({ section: t.section, text: t.line, excerpt: t.line })),
        entries: template.map((t) => ({
          entryKind: t.entryKind,
          name: t.name,
          aliases: t.aliases,
          gist: t.gist,
          parent: t.parent,
          excerpt: t.line,
          template: true,
        })),
      };
      for (const [index, piece] of pieces.entries()) {
        let result = (await store.getChunk(source.id, source.contentHash, index)) as
          PieceResult | undefined;
        if (!result) {
          ask ??= await deps.ask(job);
          await deps.gate?.();
          result = parsePieceAnswer(await ask(buildPiecePrompt(source.title, piece)));
          await store.putChunk(source.id, source.contentHash, index, result);
        }
        read.notes.push(...result.notes);
        read.entries.push(...result.entries);
        done += 1;
        await store.setBuild(campaignId, { status: 'running', done, total });
        log(`${campaignId}: read piece ${done} of ${total}`);
      }
      reads.push(read);
    }

    const [body, known] = await Promise.all([store.notes(campaignId), store.known(campaignId)]);
    const items: NewItem[] = [];
    for (const section of LORE_SECTIONS) {
      const before = readSection(body, section) ?? '';
      const there = squash(before);
      const added: string[] = [];
      const excerpts: string[] = [];
      const from = new Map<string, string>();
      for (const read of reads)
        for (const note of read.notes) {
          const text = squash(note.text);
          if (note.section !== section || there.includes(text)) continue;
          if (added.some((a) => squash(a) === text)) continue;
          added.push(note.text);
          excerpts.push(note.excerpt);
          from.set(read.source.id, read.source.contentHash);
        }
      if (added.length === 0) continue;
      const item: LoreItemBody = {
        kind: 'notes',
        section,
        before,
        after: [...(before ? [before] : []), ...added].join('\n\n'),
        excerpts,
      };
      items.push({
        body: item,
        sourceIds: [...from.keys()],
        fingerprint: fingerprint(item, [...from.values()]),
      });
    }

    const entries: FoundEntry[] = [];
    const taken = [...known];
    for (const read of reads) {
      const sorted = sortEntries(read.entries, taken, read.source.text);
      for (const { entryKind, name, aliases, gist, parent, excerpt } of sorted.save)
        entries.push({ entryKind, name, aliases, gist, parent, excerpt });
      for (const card of sorted.ask) {
        // A later source naming what an earlier one in this build already gave is not a second card.
        if (card.entryId === null && entries.some((e) => squash(e.name) === squash(card.name)))
          continue;
        items.push({
          body: card,
          sourceIds: [read.source.id],
          fingerprint: fingerprint(card, [read.source.contentHash]),
        });
      }
    }

    return store.commit(
      campaignId,
      sources.map(({ id, contentHash }) => ({ id, contentHash })),
      { entries, items },
    );
  }

  return {
    run: async (job) => {
      const campaignId = job.campaignId;
      if (!campaignId) return;
      // A source edited or deleted while we were reading makes the commit refuse. Work it out again from the ones that
      // are still as they were (their pieces are saved, so that asks the model nothing); the edited one waits for the
      // next build. Bounded, so a DM typing into a source all evening cannot hold the worker.
      let sources = await store.sourcesToRead(campaignId);
      for (let attempt = 0; attempt < 5; attempt++) {
        if (await work(campaignId, job, sources)) break;
        log(
          `${campaignId}: a source changed while it was being read; leaving it for the next build`,
        );
        const now = new Map(
          (await store.sourcesToRead(campaignId)).map((s) => [s.id, s.contentHash]),
        );
        sources = sources.filter((s) => now.get(s.id) === s.contentHash);
      }
      await store.setBuild(campaignId, { status: 'done' });
    },
    onGiveUp: async (job) => {
      if (job.campaignId) await store.setBuild(job.campaignId, { status: 'failed' });
    },
  };
}
