import { createHash } from 'node:crypto';

import {
  DEFAULT_CHUNK_CHARS,
  DEFAULT_CHUNK_OVERLAP_LINES,
  MAX_REDUCE_DEPTH,
  NOTES_READ_ATTEMPTS,
  TALE_REVIEW,
  UNGROUNDED_SHARE_LIMIT,
} from '../consts/index.js';
import type { AiSettings } from '@vtt-chat-app/shared';
import type { GenerateText, SummaryContext, SummaryKind, Utterance } from '../types/index.js';
import { chunkLines } from './chunk.js';
import type { StructuredNotes } from './notes.js';
import { isModelAbortMessage } from './providers/errors.js';
import { formatTimeline } from './format.js';
import { mergeNotes, NOTES_MAX_WORDS, notesWords, parseNotes, renderNotes } from './notes.js';
import { contextWindowTokens } from './tokenBudget.js';
import { fitNotes, type FitResult } from './fitNotes.js';
import {
  buildChroniclerPrompt,
  buildCondensePrompt,
  buildNotesPrompt,
  buildAvoidNames,
  buildGapNotesPrompt,
  buildNotesRepairPrompt,
  buildStoryPrompt,
  taleLimit,
} from './prompts.js';
import { trimTaleToWords } from './taleLength.js';
import { NOTHING_OF_NOTE, isThin } from './quality/contentGate.js';
import { missingFromNotes } from './quality/gaps.js';
import { groundNotes, stripSentencesNaming, ungroundedInTale } from './quality/grounding.js';
import { reviewTale } from './quality/review.js';
import { plainQuotes, tidyTaleMarkdown } from './quality/sentences.js';
import { stripTableTalk } from './quality/tableTalk.js';
import { LadderExhaustedError, type Check, type Ladder } from './quality/ladder.js';

/** How far past its word limit a tale may run before it is cut back (a model rarely lands on the number). */
const TALE_SLACK = 1.3;

/** Greedily packs whole notes into groups of at most `maxChars`; an oversize note stands alone. */
export function groupByBudget(notes: readonly string[], maxChars: number): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const note of notes) {
    if (current.length > 0 && size + note.length > maxChars) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(note);
    size += note.length;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/**
 * Removes a reasoning model's `<think>…</think>` preamble, which some servers return inside the answer
 * (an OpenAI-compatible endpoint, or Ollama without `think: false`). Only the summary is stored.
 */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .trim();
}

/**
 * The two roles a summary needs (prompts.ts). They may be one model or two: the scribe wants a model that
 * sticks to the text, the bard one that writes well. A plain `GenerateText` is used for both.
 */
/** A bard with nothing left unresolved sometimes still writes the closing "Next time:" and stops; drop the stub. */
export function tidyTale(text: string): string {
  return text.replace(/\n+\s*\**Next time:?\**:?\s*$/i, '').trim();
}

/** A tale with its real-world sentences cut; the campaign's memory and the GM's notes say what its own world holds. */
function withoutTableTalk(tale: string, context: SummaryContext): string {
  return stripTableTalk(tale, {
    ...(context.gameMaster ? { gameMaster: context.gameMaster } : {}),
    world: [...(context.memory ?? []), ...(context.gmNotes ? [context.gmNotes] : [])],
  }).text;
}

export interface SummaryModels {
  /** Takes the notes, shortens them when they outgrow one call, and writes the Game Master's brief. */
  scribe: GenerateText;
  /** Tells the tale from the notes. */
  bard: GenerateText;
}

const asModels = (models: GenerateText | SummaryModels): SummaryModels =>
  typeof models === 'function' ? { scribe: models, bard: models } : models;

export interface NotesOptions {
  context?: SummaryContext;
  chunkChars?: number;
  overlapLines?: number;
  /**
   * The word count this stretch's notes are condensed toward (default `NOTES_MAX_WORDS`). A chaptered
   * session takes its notes one chapter at a time and simply concatenates them (`processRecording.ts`),
   * so the caller lowers this per chapter (roughly `NOTES_MAX_WORDS / chapter count`) to keep the whole
   * session's stored notes near the cap instead of every chapter reaching it on its own.
   */
  maxWords?: number;
  /**
   * The backend `writeFromNotes`'s condense loop checks its token estimate against (`contextWindowTokens`).
   * Omitted only by callers that have not been updated to pass it yet; `contextWindowTokens` itself already
   * falls back to the measured local default when a caller passes `{ kind: 'local', context: null }` or
   * equivalent, so this field's own absence is a second, separate fallback for an even older caller.
   */
  llm?: AiSettings['llm'];
  /**
   * The operator's `ai.fallback.enabled`: whether this call could fail over to the local model mid-job.
   * Passed to `contextWindowTokens` so the condense loop sizes for whichever window is smaller — the
   * configured backend's or the local fallback's fixed one — rather than trusting a window a failed-over
   * call can't actually be served at.
   */
  fallbackEnabled?: boolean;
  /** The repair ladder for the scribe (0.8.3): gates, grounding and other models. Omitted: the plain behaviour. */
  ladder?: Ladder;
  /** Names the table knows (cast, characters, glossary, memory): never taken for inventions by the grounding check. */
  known?: readonly string[];
  /**
   * Pieces already read by an earlier attempt (0.8.5), keyed by piece index and carrying the piece's text hash. A job
   * that dies at hour five of a long, unchaptered session resumes at the piece it reached instead of reading the whole
   * transcript again. A saved piece whose hash does not match the text now at that index is ignored: the transcript or
   * the cut changed, so the old notes no longer stand in for it.
   */
  resume?: ReadonlyMap<number, { hash: string; notes: string }>;
  /**
   * Called with each piece's finished notes, for the caller to keep (0.8.5). A checkpoint is an optimisation, so a
   * failure to keep one is swallowed: it must never cost a job that has already read the piece.
   */
  onChunk?: (chunk: NotesChunk) => Promise<void>;
}

/** One piece of a stretch that has been read, as a checkpoint (0.8.5). */
export interface NotesChunk {
  /** Where the piece sits in the cut, from zero. */
  index: number;
  /** The piece's text, hashed: a resume only trusts notes whose hash still matches. */
  hash: string;
  /** The scribe's notes for the piece, as written (one block, not yet merged or condensed). */
  notes: string;
}

export interface Notes {
  /** One block of notes per piece of the transcript, in order. */
  notes: string[];
  modelCalls: number;
}

export interface SummariseOptions extends NotesOptions {
  kind: SummaryKind;
  /**
   * Cuts the notes down to fit the window. The records job passes one shared by every summary of a recording, so the notes
   * are shortened once, not again for the session tale, each character's tale and the brief (0.6.4 did, and spent
   * 800,000 tokens on one session). Omitted: `fitNotes` runs for this summary alone.
   */
  fit?: (notes: string[]) => Promise<FitResult>;
  /** The repair ladder for the storyteller (0.8.3): a tale is checked against its notes and rewritten once if it names what they never held. */
  storyLadder?: Ladder;
  /** A second model's ladder for the review of each finished tale (0.8.3); omitted: no review. */
  reviewLadder?: Ladder;
}

export interface SummaryResult {
  kind: SummaryKind;
  text: string;
  /** Carried through to the API: a DM-only summary must never be served to players. */
  dmOnly: boolean;
  /** Model calls made, for the job log and for sizing. */
  modelCalls: number;
}

/** A piece's text, hashed: a resume only trusts notes whose hash still matches (0.8.5). */
const chunkHash = (chunk: string): string => createHash('sha256').update(chunk).digest('hex');

/**
 * Pass one: the scribe reads the transcript, piece by piece, and writes down what happened. A 4 to 8 hour
 * session is far past one context window, so several pieces is the normal case, not the edge case.
 *
 * Done **once per stretch of recording** and shared by every summary of it (the tale, each character's tale,
 * the Game Master's brief). Before 0.5.2 each summary re-read the whole transcript: about eight full readings
 * for a five-player session, where this is one.
 */
export async function takeNotes(
  scribe: GenerateText,
  utterances: readonly Utterance[],
  options: NotesOptions = {},
): Promise<Notes> {
  if (utterances.length === 0) {
    throw new Error('nothing to summarise: the transcript is empty');
  }
  const context = options.context ?? {};
  const ladder = options.ladder;
  const known = options.known ?? [];
  // A stretch with one line in it is not put to a model: asked to describe nothing, a model describes something.
  if (ladder && isThin(utterances)) return { notes: [NOTHING_OF_NOTE], modelCalls: 0 };
  const lines = formatTimeline(utterances, context.cues);
  const chunks = chunkLines(
    lines,
    options.chunkChars ?? DEFAULT_CHUNK_CHARS,
    options.overlapLines ?? DEFAULT_CHUNK_OVERLAP_LINES,
  );
  let modelCalls = 0;
  const ask = async (prompt: string): Promise<string> => {
    modelCalls += 1;
    return stripThinking(await scribe(prompt));
  };
  const read = async (prompt: string): Promise<StructuredNotes | undefined> => {
    const answer = await ask(prompt);
    const parsed = parseNotes(answer);
    if (parsed) return parsed;
    // Not readable: first ask for the same notes laid out properly, which is cheap.
    return parseNotes(await ask(buildNotesRepairPrompt(answer)));
  };

  const abortedOn = (e: unknown): boolean =>
    isModelAbortMessage(e instanceof Error ? e.message : String(e));
  const readAttempts = async (prompt: string): Promise<StructuredNotes | undefined> => {
    let parsed: StructuredNotes | undefined;
    // Still not readable: read the transcript again. Never a weaker fallback (decision 7): the job fails and retries.
    for (let attempt = 0; attempt < NOTES_READ_ATTEMPTS && !parsed; attempt += 1) {
      parsed = await read(prompt);
    }
    return parsed;
  };

  const pieces: StructuredNotes[] = [];
  /** One chunk through the ladder: refused when unreadable or mostly invented, halved, then given to the next model. */
  const readGrounded = async (chunk: string, index: number): Promise<StructuredNotes> => {
    const parse = (answer: string) => parseNotes(stripThinking(answer));
    // The fullest notes that were readable but mostly invented, with the inventions cut: if every model is refused the same way,
    // these are better than failing the job (the DM's morning is better with true notes than with none).
    let salvage: StructuredNotes | undefined;
    const lines = (n: StructuredNotes): number =>
      Object.values(n).reduce((t, l) => t + l.length, 0);
    const check: Check = (answer) => {
      const parsed = parse(answer);
      if (!parsed) return 'unreadable';
      const grounded = groundNotes(parsed, { text: chunk, known });
      if (grounded.ungroundedShare < UNGROUNDED_SHARE_LIMIT) return undefined;
      if (!salvage || lines(grounded.notes) > lines(salvage)) salvage = grounded.notes;
      return 'ungrounded';
    };
    modelCalls += 1;
    let answer: string;
    try {
      answer = await ladder!.askSplit(
        chunk.split('\n'),
        (part) => buildNotesPrompt(part, index, chunks.length, context),
        check,
        (answers) => renderNotes(mergeNotes(answers.map((a) => parse(a)!))),
      );
    } catch (error) {
      if (error instanceof LadderExhaustedError && salvage && lines(salvage) > 0) return salvage;
      throw error;
    }
    const first = groundNotes(parse(answer)!, { text: chunk, known }).notes;
    // A second look: names spoken more than once that the notes never mention get one more, narrower, question. Optional
    // work: a failure here costs only the extra notes, never the job.
    const speakers = utterances.map((u) => u.speaker.name);
    const missing = missingFromNotes(chunk, renderNotes(first), speakers).slice(0, 6);
    if (missing.length === 0) return first;
    try {
      modelCalls += 1;
      const more = await ladder!.ask(buildGapNotesPrompt(chunk, missing), (a) =>
        /nothing of note/i.test(a) || parse(a) ? undefined : 'unreadable',
      );
      const extra = parse(more);
      if (!extra) return first;
      return mergeNotes([first, groundNotes(extra, { text: chunk, known }).notes]);
    } catch {
      return first;
    }
  };

  /** One piece through the scribe from scratch: the ladder path, or the plain read with its abort retry. */
  const readChunk = async (chunk: string, index: number): Promise<StructuredNotes> => {
    if (ladder) return readGrounded(chunk, index);
    const prompt = buildNotesPrompt(chunk, index, chunks.length, context);
    let parsed: StructuredNotes | undefined;
    try {
      parsed = await readAttempts(prompt);
    } catch (e) {
      // A model that aborted on this content (Ollama: "token repeat limit reached") is tried once
      // more, same backend; any other failure, such as a server that cannot be reached, is not ours
      // to hide, and propagates immediately.
      if (!abortedOn(e)) throw e;
      try {
        parsed = await readAttempts(prompt);
      } catch (again) {
        if (!abortedOn(again)) throw again;
        throw new Error(
          `the scribe's notes for part ${index + 1} of ${chunks.length} could not be written: the model aborted generation (repeat limit) — check its context size or repeat-penalty settings`,
          { cause: again },
        );
      }
    }
    if (!parsed) {
      throw new Error(
        `the scribe's notes for part ${index + 1} of ${chunks.length} were unreadable after ${NOTES_READ_ATTEMPTS} readings`,
      );
    }
    return parsed;
  };

  // A piece saved by an earlier attempt is not read again (0.8.5); each piece that is read is handed back as soon as
  // it is finished, so a job that dies later resumes here rather than at piece one.
  for (const [index, chunk] of chunks.entries()) {
    const hash = chunkHash(chunk);
    const saved = options.resume?.get(index);
    const cached = saved?.hash === hash ? parseNotes(saved.notes) : undefined;
    if (cached) {
      pieces[index] = cached;
      continue;
    }
    const piece = await readChunk(chunk, index);
    pieces[index] = piece;
    try {
      await options.onChunk?.({ index, hash, notes: renderNotes(piece) });
    } catch {
      // The piece is read; keeping it only ever saves a retry, so it never fails the job.
    }
  }

  // One set of notes for the stretch (a repeat from the overlap once), kept to about the cap.
  // Word-based, not token-based like writeFromNotes's condense loop below: this is a stable, cheap length
  // target set once per chapter (today's per-chapter cap sharing), not the real fit-in-window decision
  // taken right before a single model call — that one has to compare against the real window, this one
  // doesn't.
  const cap = options.maxWords ?? NOTES_MAX_WORDS;
  let merged = mergeNotes(pieces);
  for (let round = 0; round < MAX_REDUCE_DEPTH && notesWords(merged) > cap; round += 1) {
    const condense = buildCondensePrompt([renderNotes(merged)], context);
    const shorter = ladder
      ? parseNotes(
          stripThinking(
            await ladder.ask(condense, (a) =>
              parseNotes(stripThinking(a)) ? undefined : 'unreadable',
            ),
          ),
        )
      : await read(condense);
    if (!shorter || notesWords(shorter) >= notesWords(merged)) break;
    merged = shorter;
  }
  return { notes: [renderNotes(merged)], modelCalls };
}

/**
 * Pass two: one summary written from the notes. The bard tells the tale (session, chapter, character); the
 * scribe writes the Game Master's brief. Notes too long for one call are shortened first, round by round.
 */
export async function writeFromNotes(
  models: GenerateText | SummaryModels,
  taken: readonly string[],
  options: SummariseOptions,
): Promise<SummaryResult> {
  const { scribe, bard } = asModels(models);
  const context = options.context ?? {};
  const chunkChars = options.chunkChars ?? DEFAULT_CHUNK_CHARS;
  const window = contextWindowTokens(
    options.llm ?? { kind: 'local', model: null, context: null },
    options.fallbackEnabled ?? false,
  );
  let modelCalls = 0;
  const call = async (model: GenerateText, prompt: string): Promise<string> => {
    modelCalls += 1;
    return stripThinking(await model(prompt));
  };

  // Too long for one call: a recap that fits (see fitNotes), shared with the other summaries of the recording when the job says so.
  const fitted = options.fit
    ? await options.fit([...taken])
    : await fitNotes(async (prompt) => stripThinking(await scribe(prompt)), taken, {
        context,
        window,
        chunkChars,
      });
  modelCalls += fitted.modelCalls;
  const notes = fitted.notes;

  /** A tale through the storyteller's ladder: checked against its notes, rewritten once if it names what they never held. */
  const groundedTale = async (ladder: Ladder): Promise<string> => {
    const prompt = buildStoryPrompt(
      options.kind as Exclude<SummaryKind, 'dm-only'>,
      notes,
      context,
    );
    const known = [
      ...(options.known ?? []),
      ...(context.characterName ? [context.characterName] : []),
    ];
    // What the sheets said is as good as the notes for checking a tale: it was offered to the storyteller.
    const support = [
      ...notes,
      ...(context.condition ?? []),
      ...(context.appearance ?? []),
      ...(context.portrait ?? []),
    ];
    const offenders = (text: string) => ungroundedInTale(text, support.join('\n'), known);
    modelCalls += 1;
    let tale = tidyTale(stripThinking(await ladder.ask(prompt)));
    let bad = offenders(tale);
    if (bad.length > 0) {
      ladder.record('ungrounded');
      modelCalls += 1;
      tale = tidyTale(stripThinking(await ladder.ask(prompt + buildAvoidNames(bad))));
      bad = offenders(tale);
      if (bad.length > 0) tale = stripSentencesNaming(tale, bad);
    }
    if (TALE_REVIEW && options.reviewLadder) {
      modelCalls += 1;
      const reviewed = await reviewTale(
        options.reviewLadder,
        tale,
        support,
        async (unsupported) => {
          modelCalls += 1;
          const again = tidyTale(
            stripThinking(await ladder.ask(prompt + buildAvoidNames(unsupported))),
          );
          return stripSentencesNaming(again, offenders(again));
        },
      );
      if (reviewed.removed.length > 0) ladder.record('ungrounded');
      tale = reviewed.text;
    }
    return tale;
  };

  const text =
    options.kind === 'dm-only'
      ? options.ladder
        ? stripThinking(await options.ladder.ask(buildChroniclerPrompt(notes, context)))
        : await call(scribe, buildChroniclerPrompt(notes, context))
      : // After every cut: quotes in plain marks, and no fragment a cut left behind (0.8.3).
        tidyTaleMarkdown(
          plainQuotes(
            trimTaleToWords(
              // Table talk (a phone ringing, the Game Master by name) is cut before the length cap (0.8.4).
              withoutTableTalk(
                options.storyLadder
                  ? await groundedTale(options.storyLadder)
                  : tidyTale(await call(bard, buildStoryPrompt(options.kind, notes, context))),
                context,
              ),
              // The prompt asks for the limit; a model gets some slack, then the tale is cut to whole sentences.
              Math.ceil(taleLimit(options.kind, notes, context) * TALE_SLACK),
            ),
          ),
        );
  return { kind: options.kind, text, dmOnly: options.kind === 'dm-only', modelCalls };
}

/** Both passes for one summary: notes, then the summary. The records job shares the notes instead (see `takeNotes`). */
export async function summarise(
  models: GenerateText | SummaryModels,
  utterances: readonly Utterance[],
  options: SummariseOptions,
): Promise<SummaryResult> {
  const taken = await takeNotes(asModels(models).scribe, utterances, options);
  const result = await writeFromNotes(models, taken.notes, options);
  return { ...result, modelCalls: result.modelCalls + taken.modelCalls };
}
