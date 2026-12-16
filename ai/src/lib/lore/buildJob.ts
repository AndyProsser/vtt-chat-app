/**
 * Lore Import's build (0.9.1): reads a campaign's new or changed sources and leaves suggestions for the DM, plus the
 * memory entries it is sure of. Every piece's answer is saved before the next is asked for, so a restart costs one
 * piece; the result is written in one transaction at the end, so a half-finished build leaves nothing behind.
 */
import { createHash } from 'node:crypto';

import { LORE_SECTIONS, readSection, type LoreItemBody } from '@vtt-chat-app/shared';

import { chunkLines } from '../chunk.js';
import { findContradictions, type Claim } from './contradictions.js';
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
  handouts: NonNullable<PieceResult['handouts']>;
  loot: NonNullable<PieceResult['loot']>;
}

/** The longest text handout the app can make. */
const MAX_HANDOUT_CHARS = 20_000;

const escaped = (words: string): string =>
  words
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+');

/** The stretch of the source from `from` to `to`, in the source's own words, or null if they are not both in it. */
function cutOut(text: string, from: string, to: string): string | null {
  const start = new RegExp(escaped(from), 'i').exec(text);
  if (!start) return null;
  const last = new RegExp(escaped(to), 'ig');
  last.lastIndex = start.index;
  const end = last.exec(text);
  if (!end) return null;
  const body = text
    .slice(start.index, Math.max(end.index + end[0].length, start.index + start[0].length))
    .trim();
  return body.length > 0 && body.length <= MAX_HANDOUT_CHARS ? body : null;
}

/**
 * One call, tried twice. A small model now and then loops and Ollama aborts the answer; asked again it usually answers.
 * A model that is really down fails both times, and that is the job queue's to retry later.
 */
async function askTwice(ask: Ask, prompt: string): Promise<string> {
  try {
    return await ask(prompt);
  } catch {
    return ask(prompt);
  }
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
        pieces:
          source.picture || rest === ''
            ? []
            : chunkLines(rest.split('\n'), deps.pieceChars ?? PIECE_CHARS),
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
        handouts: [],
        loot: [],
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
          result = parsePieceAnswer(await askTwice(ask, buildPiecePrompt(source.title, piece)));
          await store.putChunk(source.id, source.contentHash, index, result);
        }
        read.notes.push(...result.notes);
        read.entries.push(...result.entries);
        read.handouts.push(...(result.handouts ?? []));
        read.loot.push(...(result.loot ?? []));
        done += 1;
        await store.setBuild(campaignId, { status: 'running', done, total });
        log(`${campaignId}: read piece ${done} of ${total}`);
      }
      reads.push(read);
    }

    const [body, known] = await Promise.all([store.notes(campaignId), store.known(campaignId)]);
    const items: NewItem[] = [];
    const add = (item: LoreItemBody, source: SourceToRead): void => {
      const print = fingerprint(item, [source.contentHash]);
      if (!items.some((i) => i.fingerprint === print))
        items.push({ body: item, sourceIds: [source.id], fingerprint: print });
    };
    for (const read of reads) {
      const { source } = read;
      if (source.picture)
        add(
          { kind: 'handout', title: source.title, body: null, pictureSourceId: source.id },
          source,
        );
      for (const h of read.handouts) {
        const cut = cutOut(source.text, h.from, h.to);
        if (cut)
          add(
            { kind: 'handout', title: h.title.slice(0, 200), body: cut, pictureSourceId: null },
            source,
          );
      }
      const said = squash(source.text);
      for (const l of read.loot) {
        if (!said.includes(squash(l.name)) || l.name.length > 200) continue;
        const described = l.description !== '' && said.includes(squash(l.description));
        add(
          {
            kind: 'loot',
            name: l.name,
            description: described ? l.description.slice(0, 2000) : '',
            quantity: l.quantity,
          },
          source,
        );
      }
    }

    const claims: Claim[] = reads.flatMap((read) =>
      read.notes.map((n) => ({ section: n.section, text: n.text, sourceId: read.source.id })),
    );
    const disputed = new Set<string>();
    if (new Set(claims.map((c) => c.sourceId)).size >= 2) {
      const contradictions = await findContradictions(claims, async (prompt) => {
        ask ??= await deps.ask(job);
        await deps.gate?.();
        return askTwice(ask, prompt);
      });
      for (const item of contradictions) {
        const ids = item.options.map((o) => o.sourceId);
        const hashes = ids.map((id) => sources.find((s) => s.id === id)!.contentHash);
        items.push({ body: item, sourceIds: ids, fingerprint: fingerprint(item, hashes) });
        for (const o of item.options) disputed.add(squash(o.text));
      }
    }

    for (const section of LORE_SECTIONS) {
      const before = readSection(body, section) ?? '';
      const there = squash(before);
      const added: string[] = [];
      const excerpts: string[] = [];
      const from = new Map<string, string>();
      for (const read of reads)
        for (const note of read.notes) {
          const text = squash(note.text);
          if (note.section !== section || there.includes(text) || disputed.has(text)) continue;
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
