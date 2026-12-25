/**
 * Lore Import's build (0.9.1): reads a campaign's new or changed sources and leaves suggestions for the DM, plus the
 * memory entries it is sure of. Every piece's answer is saved before the next is asked for, so a restart costs one
 * piece; the result is written in one transaction at the end, so a half-finished build leaves nothing behind.
 */
import { createHash } from 'node:crypto';

import { LORE_SECTIONS, readSection, type LoreItemBody } from '@vtt-chat-app/shared';

import { chunkLines } from '../chunk.js';
import { askTwice, type Ask } from './ask.js';
import { PIECE_CHARS } from './pieces.js';
import { findContradictions, type Claim } from './contradictions.js';
import type { JobHandler } from '../jobs/worker.js';
import type { Job } from '../../types/index.js';
import {
  buildNotesPrompt,
  buildPiecePrompt,
  parsePieceAnswer,
  splitSource,
  type FoundEntry,
  type PieceResult,
} from './prompt.js';
import { sortEntries } from './sort.js';
import type { CommitResult, LoreBuildStore, NewItem, SourceToRead } from './store.js';
import { inSourceCase, titled } from './casing.js';
import { headingHandouts } from './handoutHeadings.js';
import { wholeFences } from './fences.js';

export const LORE_BUILD_JOB = 'lore-build';

/** A piece shorter than this is too little to ask about twice. */
const MIN_NOTE_PIECE_CHARS = 600;

export type { Ask } from './ask.js';

export interface LoreBuildDeps {
  store: LoreBuildStore;
  /** The model for one job, from the operator's settings at the time it runs. */
  ask: (job: Job) => Promise<Ask>;
  /** Waits while a table records, when the operator asked for that. */
  gate?: () => Promise<void>;
  pieceChars?: number;
  log?: (message: string) => void;
  /** Runs once a build is written (0.9.6: the link run). Its failure never fails the build. */
  afterCommit?: (campaignId: string, ask: () => Promise<Ask>) => Promise<void>;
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
  /** With the piece of the source each was found in: its words are looked for there and nowhere else. */
  handouts: (NonNullable<PieceResult['handouts']>[number] & { piece: string })[];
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

const HEADING = /^\s{0,3}#{1,6}\s/;
/** A line of dashes, stars or underscores on its own: the break between one handout and the next. */
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
/** Less than this much once the markdown marks are taken away is a label or a caption, not text to hand over. */
const MIN_HANDOUT_CHARS = 40;
/**
 * Words that say a stretch is the DM's own (a tracker, a checklist, a secret), a stat line, or meant for one character
 * alone. A handout is text every player may read, so none of these may be in it, in its title, or in a heading above it.
 */
const NOT_FOR_PLAYERS =
  /\bDM[- ]?only\b|\bGM[- ]?only\b|\bDM (tracker|checklist|notes|guidance|advice)\b|\bwhispers?\b|\(individual\)|\[[ x]\]|\battunement\b|\bsecrets?\b|\bstat ?block\b|\bprivate\b|\bread[- ]?aloud only\b/i;

/** The DM talking to themselves, in a place a player may see: not for a loot description. */
const DM_VOICE = /\bthematic(ally)?\b|\bstory item\b|\b(DM|GM)\b|\bplot\b/i;

/** A real handout has a title of its own; "Party Handout 2" is a reference in the DM's prose, not a name. */
const NUMBERED_HANDOUT = /^\s*(party |individual |player )?handouts?\s*[\dA-Z]?\s*$/i;

const plain = (s: string): string => s.replace(/[>#*_\s-]/g, '');

/** Where the line after `index` starts, or the end of the text. */
function nextLine(text: string, index: number): number {
  const at = text.indexOf('\n', index);
  return at === -1 ? text.length : at + 1;
}

/** The first heading or rule line that starts at or after `from`: where a handout cannot run past. */
function boundaryAfter(text: string, from: number): number {
  let at = from;
  while (at < text.length) {
    const end = nextLine(text, at);
    const line = text.slice(at, end).replace(/\n$/, '');
    if (HEADING.test(line) || RULE.test(line)) return at;
    at = end;
  }
  return text.length;
}

/**
 * The stretch of `piece` (the part of the source the model was shown) from `from` to `to`, in its own words, or null if
 * they are not both in it. A handout never runs past the next heading or rule: an overlong cut would take the DM's own
 * notes with it. If `from` is a heading, the handout is what is written under it.
 */
function cutOut(piece: string, from: string, to: string): { body: string; start: number } | null {
  const match = new RegExp(escaped(from), 'i').exec(piece);
  if (!match) return null;
  let start = match.index;
  const lineStart = piece.lastIndexOf('\n', start) + 1;
  const lineEnd = nextLine(piece, start);
  if (HEADING.test(piece.slice(lineStart, lineEnd).replace(/\n$/, ''))) {
    start = lineEnd;
    while (start < piece.length && /\s/.test(piece[start] ?? '')) start += 1;
  }
  const limit = boundaryAfter(piece, nextLine(piece, start) === start ? start : start);
  const last = new RegExp(escaped(to), 'ig');
  last.lastIndex = start;
  const end = last.exec(piece);
  const stop = end && end.index + end[0].length <= limit ? end.index + end[0].length : limit;
  const body = wholeFences(piece.slice(0, start), piece.slice(start, Math.max(stop, start)).trim());
  if (plain(body).length < MIN_HANDOUT_CHARS) return null;
  return body.length <= MAX_HANDOUT_CHARS ? { body, start } : null;
}

/** The headings above `at`, nearest first, each one level higher than the one before: the sections it sits inside. */
function headingsAbove(piece: string, at: number): string[] {
  const found: string[] = [];
  let level = 7;
  for (const line of piece.slice(0, at).split('\n').reverse()) {
    const mark = /^\s{0,3}(#{1,6})\s/.exec(line)?.[1]?.length;
    if (mark !== undefined && mark < level) {
      found.push(line);
      level = mark;
    }
  }
  return found;
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** The same words, or one holding the other (when the shorter is long enough to be more than a coincidence). */
const sameWords = (a: string, b: string): boolean => {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= MIN_HANDOUT_CHARS && long.includes(short);
};

export function createLoreBuildHandler(deps: LoreBuildDeps): JobHandler {
  const { store } = deps;
  const log = deps.log ?? (() => undefined);

  async function work(
    campaignId: string,
    buildId: string,
    job: Job,
    sources: readonly SourceToRead[],
  ): Promise<CommitResult> {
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
    if (!(await store.setBuild(buildId, { status: 'running', done, total }))) return 'cancelled';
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
          // A piece with real text and no note gets one more, notes-only question.
          if (result.notes.length === 0 && piece.length >= MIN_NOTE_PIECE_CHARS) {
            const more = parsePieceAnswer(
              await askTwice(ask, buildNotesPrompt(source.title, piece)),
            );
            result = { ...result, notes: more.notes };
          }
          await store.putChunk(source.id, source.contentHash, index, result);
        }
        read.notes.push(...result.notes);
        read.entries.push(...result.entries);
        read.handouts.push(...(result.handouts ?? []).map((h) => ({ ...h, piece })));
        read.loot.push(...(result.loot ?? []));
        done += 1;
        if (!(await store.setBuild(buildId, { status: 'running', done, total })))
          return 'cancelled';
        log(`${campaignId}: read piece ${done} of ${total}`);
      }
      reads.push(read);
    }

    const [body, known, held] = await Promise.all([
      store.notes(campaignId),
      store.known(campaignId),
      store.held(campaignId),
    ]);
    // What the campaign already has is never suggested again, however it is spelled or spaced.
    // A picture is told apart by its title; text is told apart by its words, so a different letter that happens to
    // be called "Letter" is still suggested.
    const heldTitles = new Set(
      held.handouts.filter((h) => h.body === null).map((h) => squash(h.title)),
    );
    const heldBodies = held.handouts.flatMap((h) => (h.body === null ? [] : [squash(h.body)]));
    const heldLoot = new Set(held.loot.map(squash));
    // The model names the same item in different cases, and two sources can both mention it: one suggestion.
    const seenLoot = new Set<string>();
    const alreadyHeld = (text: string): boolean =>
      heldBodies.some((b) => sameWords(b, squash(text)));
    const items: NewItem[] = [];
    const add = (item: LoreItemBody, source: SourceToRead): void => {
      const print = fingerprint(item, [source.contentHash]);
      if (!items.some((i) => i.fingerprint === print))
        items.push({ body: item, sourceIds: [source.id], fingerprint: print });
    };
    for (const read of reads) {
      const { source } = read;
      if (source.picture && !heldTitles.has(squash(source.title)))
        add(
          { kind: 'handout', title: source.title, body: null, pictureSourceId: source.id },
          source,
        );
      const cuts: string[] = [];
      // The DM's own "### Handout 1 — The Job" headings first, then what the model found.
      const candidates = [
        ...headingHandouts(source.text).map((h) => ({
          title: titled(h.title),
          cut: h.body,
          above: headingsAbove(source.text, h.start),
          // The DM called it a handout: its title and the headings above it are checked, its words are not.
          named: true,
        })),
        ...read.handouts.flatMap((h) => {
          const found = cutOut(h.piece, h.from, h.to);
          return found
            ? [
                {
                  title: h.title,
                  cut: found.body,
                  above: headingsAbove(h.piece, found.start),
                  named: false,
                },
              ]
            : [];
        }),
      ];
      for (const { title, cut, above, named } of candidates) {
        // Guidance, items and whispers are not handouts, whatever the model called them.
        if ([title, ...(named ? [] : [cut]), ...above].some((t) => NOT_FOR_PLAYERS.test(t)))
          continue;
        if (NUMBERED_HANDOUT.test(title)) continue;
        if (alreadyHeld(cut)) continue;
        // The same text found twice, or inside another cut, is one handout.
        if (cuts.some((c) => c.includes(cut) || cut.includes(c))) continue;
        cuts.push(cut);
        add(
          { kind: 'handout', title: title.slice(0, 200), body: cut, pictureSourceId: null },
          source,
        );
      }
      const said = squash(source.text);
      for (const l of read.loot) {
        if (!said.includes(squash(l.name)) || l.name.length > 200) continue;
        if (heldLoot.has(squash(l.name)) || seenLoot.has(squash(l.name))) continue;
        seenLoot.add(squash(l.name));
        // The DM's own commentary on an item ("thematically perfect…") is not something to show with it.
        const described =
          l.description !== '' &&
          said.includes(squash(l.description)) &&
          !DM_VOICE.test(l.description);
        add(
          {
            kind: 'loot',
            name: inSourceCase(l.name, source.text),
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
      buildId,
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
      // The DM may have cancelled the build before this began, or may cancel it while it reads: then nothing is written.
      const buildId = await store.activeBuild(campaignId);
      if (!buildId) return;
      let sources = await store.sourcesToRead(campaignId);
      let written = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        const outcome = await work(campaignId, buildId, job, sources);
        if (outcome === 'cancelled') {
          log(`${campaignId}: the build was cancelled`);
          return;
        }
        if (outcome === 'written') {
          written = true;
          break;
        }
        log(
          `${campaignId}: a source changed while it was being read; leaving it for the next build`,
        );
        const now = new Map(
          (await store.sourcesToRead(campaignId)).map((s) => [s.id, s.contentHash]),
        );
        sources = sources.filter((s) => now.get(s.id) === s.contentHash);
      }
      await store.setBuild(buildId, { status: 'done' });
      if (!written) return;
      try {
        await deps.afterCommit?.(campaignId, () => deps.ask(job));
      } catch (error) {
        log(`${campaignId}: the build is done, but looking for links failed: ${String(error)}`);
      }
    },
    onGiveUp: async (job) => {
      const buildId = job.campaignId ? await store.activeBuild(job.campaignId) : null;
      if (buildId) await store.setBuild(buildId, { status: 'failed' });
    },
  };
}
