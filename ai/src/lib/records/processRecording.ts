import { randomUUID } from 'node:crypto';

import { effectiveBard, type AiSettings } from '@vtt-chat-app/shared';

import type {
  GenerateText,
  Job,
  JobModels,
  Segment,
  SummaryContext,
  SummaryKind,
  TranscribeWav,
  Utterance,
} from '../../types/index.js';
import type { LlmUsage } from '../../consts/claude.js';
import { stateHints } from '../stateHints.js';
import type { PortraitCharacter, PortraitStore } from '../portrait/store.js';
import { taleLines, type TaleLines } from '../portrait/taleLines.js';
import { nudgeThin } from '../portrait/nudge.js';
import { whoPlayed } from '../portrait/whoPlayed.js';
import { describeJobModels, type LocalModelNames } from '../jobModels.js';
import { chatUtterances, mergeTimeline } from '../chat.js';
import { formatTranscript } from '../format.js';
import { CANCELLED_MESSAGE } from '../jobs/queue.js';
import type { JobHandler } from '../jobs/worker.js';
import { mergeTranscripts } from '../merge.js';
import { buildWhisperPrompt, correctSegments } from '../vocabulary.js';
import {
  MEMORY_MAX_UPDATES,
  planMemoryUpdate,
  buildMemoryPrompt,
  findDuplicateEntries,
  foldSuggestion,
  packMemoryBatches,
  splitMemoryBatch,
  type MemoryAnswer,
  type MemoryEntry,
  type MemoryRelation,
  type MemoryUpdate,
  parseMemoryAnswer,
  resolveRelations,
} from '../memory.js';
import { isContextOverflowMessage } from '../providers/errors.js';
import {
  buildConnectionsPrompt,
  parseConnectionsAnswer,
  pickConnectionPairs,
  type ConnectionsAnswer,
} from '../connections.js';
import { buildMemoryPackage } from '../memoryPackage.js';
import { addEarlierLinksToBrief, NO_SPEECH_TEXT } from './briefLinks.js';
import { groundedFallbackUpdate, missingFromMemory, namedInNotes } from '../quality/gaps.js';
import { ungroundedInTale } from '../quality/grounding.js';
import { keyOf, nearMiss } from '../names.js';
import { mergeNotes, parseNotes, type StructuredNotes } from '../notes.js';
import { createLadder, type Ladder, type Rung } from '../quality/ladder.js';
import { buildJobProviders } from '../providers/fromSettings.js';
import { NOTES_MAX_WORDS } from '../notes.js';
import {
  BARD_SAMPLING,
  CONDENSE_THRESHOLD,
  MEMORY_ANSWER_TOKENS,
  MEMORY_STEP_ATTEMPTS,
  SCRIBE_SAMPLING,
  type Sampling,
  LADDER_RETIRE_AFTER,
} from '../../consts/index.js';
import { contextWindowTokens, estimateTokens } from '../tokenBudget.js';
import { fitNotes, type FitResult } from '../fitNotes.js';
import { buildGapMemoryPrompt, formatNotes, parseStoredNotes } from '../prompts.js';
import { stripThinking, takeNotes, writeFromNotes, type SummaryModels } from '../summarise.js';
import { planSummaries } from '../summaryPlan.js';
import { createDynamicPool } from './dynamicPool.js';
import type { RecordsStore } from './recordsStore.js';
import { titleTale } from './taleTitle.js';

export const PROCESS_RECORDING_JOB = 'process-recording';

// Found 2026-11-22: 10 chapters fired at once queued for 13 minutes with no progress output on a
// single-GPU remote Ollama. Pacing a few at a time keeps a GPU-bound backend busy without starving it.
const CHAPTER_CONCURRENCY = 2;

export interface ProcessRecordingDeps {
  records: RecordsStore;
  /** The always-configured local backends: the default, and the fallback for a remote one. */
  localTranscribe: (language: string, prompt?: string) => TranscribeWav;
  localGenerate: GenerateText;
  /** The local story-teller, when it is a different model from `localGenerate` (the scribe). */
  localStory?: GenerateText;
  /** Cuts a track file into speech windows and transcribes them (`transcribeTrackFile` in production). */
  transcribeAudioFile: (file: string, transcribeWav: TranscribeWav) => Promise<Segment[]>;
  env?: {
    WHISPER_API_KEY?: string | undefined;
    LLM_API_KEY?: string | undefined;
    ANTHROPIC_API_KEY?: string | undefined;
  };
  now?: () => number;
  log?: (line: string) => void;
  /** Lines for the worker's log alone: `log` also becomes the job's latest progress. Default: `log`. */
  detail?: (line: string) => void;
  /** Asked before each Whisper window, model call, and (since Task 5) track dispatch
   *  (`createQuietGate`); absent means never wait. */
  gate?: () => Promise<void>;
  /** How many tracks may transcribe at once right now (the activity governor); absent means 1 (serial, today's behaviour). */
  trackConcurrency?: (tracksRemaining: number) => Promise<number>;
  /**
   * The local models as repair-ladder rungs (0.8.3): the primary first, then the operator's fallback models. Absent
   * (tests, other callers): the plain behaviour, with no checks and no repairs.
   */
  rungs?: { scribe: Rung[]; story: Rung[] };
  /** The local models' names (the worker's `OLLAMA_MODEL` and `OLLAMA_STORY_MODEL`), so a job can say which it used. */
  localModelNames?: LocalModelNames;
  /** Character portraits; absent: the tales are told without them. */
  portraits?: PortraitStore;
  /** Asks for a look at what each character did, once the tales are written (character portraits). */
  enqueuePortraitPlay?: (recordingId: string) => Promise<void>;
  /** Overridable for tests that inject `fetch`. */
  buildProviders?: typeof buildJobProviders;
}

/**
 * The records job for one recording: transcribe every non-private track, merge by timestamp,
 * summarise. Safe to run again after any failure — each stage is skipped when its output already
 * exists, so a retry resumes (a track already transcribed is not transcribed twice, a summary
 * already written is not regenerated) instead of starting over.
 *
 * Privacy (CLAUDE.md §8.4): private tracks are skipped here *and* excluded by the store *and*
 * rejected by a database trigger; the DM-only summary is stored with visibility `dm`.
 */
/** A prompt too long for the model, as the error (or what caused it, through a ladder) says. */
function isContextOverflow(error: unknown): boolean {
  for (let e: unknown = error; e; e = e instanceof Error ? e.cause : undefined)
    if (isContextOverflowMessage(e instanceof Error ? e.message : String(e))) return true;
  return false;
}

/**
 * The job's models with what the repair ladders did added, when they did anything. `extra` is what the steps around the
 * ladders repaired (0.8.3: the memory step's batches and splits, and an update it lost).
 */
function withRepairs(
  models: JobModels,
  ladders: readonly Ladder[],
  extra: Readonly<Record<string, number>> = {},
  memory?: string,
): JobModels {
  const counts: Record<string, number> = { ...extra };
  const used: string[] = [];
  for (const l of ladders) {
    for (const [k, n] of Object.entries(l.repairs.counts))
      if (n > 0) counts[k] = (counts[k] ?? 0) + n;
    for (const m of l.repairs.models) if (!used.includes(m)) used.push(m);
  }
  return Object.keys(counts).length === 0 && !memory
    ? models
    : { ...models, repairs: { counts, models: used, ...(memory ? { memory } : {}) } };
}

export function createProcessRecordingHandler(deps: ProcessRecordingDeps): JobHandler {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => undefined);
  const build = deps.buildProviders ?? buildJobProviders;

  const runJob = async (
    job: Job,
    seen: {
      settings?: AiSettings;
      fellBack: Set<'transcription' | 'llm'>;
      ladders: Ladder[];
      repairs: Record<string, number>;
      memoryNote?: string;
    },
    onUsage: (u: {
      model: string;
      inputTokens: number;
      outputTokens: number;
      costUsd?: number;
    }) => void,
  ): Promise<void> => {
    if (!job.recordingId) throw new Error('process-recording job has no recording');
    const recording = await deps.records.getRecording(job.recordingId);
    if (!recording) throw new Error(`recording ${job.recordingId} does not exist`);
    await deps.records.setRecordingStatus(recording.id, 'processing');

    const settings: AiSettings = await deps.records.getAiSettings();
    seen.settings = settings;
    const bumpRepair = (what: string, by = 1): void => {
      seen.repairs[what] = (seen.repairs[what] ?? 0) + by;
    };
    // Whether this may run the LLM (never Whisper — CLAUDE.md §5) on local CPU if remote is
    // unavailable. `maxLocalMinutes: null` (the default) means no limit: never refused up front,
    // so a slow-but-working job keeps going for as long as it takes — a stuck single call still
    // times out on its own (`LOCAL_GENERATE_TIMEOUT_MS`), but that is a per-call bound, not a
    // reason to refuse the whole job before trying. An operator may still set an explicit cap.
    // Unknown duration (stoppedAt somehow still null) fails safe when a cap is set, same as "too long".
    const durationMinutes =
      recording.stoppedAt !== null
        ? (recording.stoppedAt - recording.startedAt) / 60_000
        : Number.POSITIVE_INFINITY;
    const llmFallbackAllowed =
      settings.fallback.maxLocalMinutes === null ||
      durationMinutes <= settings.fallback.maxLocalMinutes;
    // The campaign's names (Stage 12): Whisper's starting prompt when the operator has it on, and the corrections
    // after. Gathered once per job; none of it for a recording whose campaign is gone.
    const mode = settings.transcription.glossary;
    const vocabulary =
      mode === 'off' ? [] : await deps.records.campaignVocabulary(recording.campaignId);
    const prompt =
      mode === 'prompt' || mode === 'both' ? buildWhisperPrompt(vocabulary) : undefined;
    // Alongside the cost tracking `onUsage` already does (outer closure, below): flag a call that ran
    // close to the configured context window, visible today via `docker compose logs worker` (a
    // `vtt-admin jobs list` column is a natural follow-up, not built here).
    const window = contextWindowTokens(settings.llm, settings.fallback.enabled);
    const checkedOnUsage: typeof onUsage = (u) => {
      if (u.inputTokens >= window * CONDENSE_THRESHOLD) {
        const pct = Math.round((u.inputTokens / window) * 100);
        log(`${recording.id}: a prompt used ${pct}% of the ${window}-token window`);
      }
      onUsage(u);
    };
    const providers = build(settings, {
      transcriptionPrompt: prompt,
      ...(deps.env ? { env: deps.env } : {}),
      localTranscribe: deps.localTranscribe,
      localGenerate: deps.localGenerate,
      ...(deps.localStory ? { localStory: deps.localStory } : {}),
      llmFallbackAllowed,
      onUsage: checkedOnUsage,
      onFallback: (what, reason) => {
        seen.fellBack.add(what);
        log(`${recording.id}: ${what} fell back to local — ${reason}`);
      },
    });

    // Local AI waits here while a table is recording, when the operator has asked for that (quietGate.ts).
    const gate = deps.gate;
    const gated = <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
      gate
        ? async (...args: A): Promise<R> => {
            await gate();
            return call(...args);
          }
        : call;

    // 1. Transcribe every track that has not been done yet, several at once (bounded by the
    // activity governor), while Whisper itself still sees only one request in flight at a time.
    const tracks = await deps.records.listTracks(recording.id);
    for (const track of tracks) {
      if (track.private) log(`${recording.id}: skipping private track ${track.id}`);
    }
    const needsWork = tracks.filter((track) => !track.private && track.transcribedAt === null);
    const trackPool = createDynamicPool({
      currentLimit: async () => (await deps.trackConcurrency?.(needsWork.length)) ?? 1,
      ...(gate ? { gate } : {}),
    });
    // However many tracks run at once, Whisper itself only ever sees one request at a time.
    const whisperMutex = createDynamicPool({ currentLimit: async () => 1 });
    const mutexedTranscribeWav: TranscribeWav = (wav) =>
      whisperMutex.run(() => gated(providers.transcribe.call)(wav));

    const settled = await Promise.allSettled(
      needsWork.map((track) =>
        trackPool.run(async () => {
          log(`${recording.id}: transcribing ${track.speakerName}`);
          const heard = await deps.transcribeAudioFile(track.filePath, mutexedTranscribeWav);
          const segments =
            mode === 'corrections' || mode === 'both' ? correctSegments(heard, vocabulary) : heard;
          await deps.records.saveTrackTranscript(track.id, segments, now());
        }),
      ),
    );
    // One track's failure never costs the others their already-saved work: every track that
    // succeeded is saved above before this throws, so a retry only has to redo the one that failed.
    const failed = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) throw failed.reason;

    // 2. Merge, 3. summarise.
    // Spoken lines, plus what people typed into the public chat during the recording (never whispers).
    const events = await deps.records.listRecordingEvents(recording.id);
    const utterances = mergeTimeline(
      mergeTranscripts(await deps.records.listTranscripts(recording.id)),
      chatUtterances(events, recording.startedAt),
    );
    const campaignName = await deps.records.campaignName(recording.campaignId);
    // The DM's own account and name, so the prompts call the Game Master what the table calls them (2026-12-14).
    const dm = await deps.records.campaignDm(recording.campaignId);
    // Session and DM-only; a chapter per part when it was paused; one per player's character.
    const plan = planSummaries({
      utterances,
      events,
      startedAt: recording.startedAt,
      playerIds: new Set(await deps.records.playerIds(recording.campaignId)),
      ...(dm ? { dm } : {}),
      ...(campaignName ? { campaignName } : {}),
    });

    // Who tells the tale and under what limits (Stage 12 G), and what the Game Master's own notes may reach: the
    // Chronicler (the Game Master's brief) and the Tipsy Minstrel only. The scribe and every other storyteller never
    // get them. The campaign's storyteller is read once, here, with the operator's switches applied.
    const storyteller = effectiveBard(
      await deps.records.campaignBard(recording.campaignId),
      settings.tale.storytellersOff,
    );
    let gmNotes: Promise<string> | undefined;
    // Campaign memory (Stage 12 F): what earlier sessions taught. Read before this session changes it, and only for
    // the tale and the brief; this session's own first-met entries (a reprocess) are left out, so it is not "met before".
    const memoryOn = settings.memory.enabled;
    const known = memoryOn ? await deps.records.listMemory(recording.campaignId) : [];
    const knownRelations = memoryOn
      ? await deps.records.listMemoryRelations(recording.campaignId)
      : [];
    const telling = async (
      kind: SummaryKind,
      notes: readonly string[],
    ): Promise<Partial<SummaryContext>> => {
      const wantsNotes = kind === 'dm-only' || storyteller === 'drunken';
      // A DM-only entry (0.8.0: the DM's own glossary terms are memory now) never reaches a tale the players read;
      // only the brief, and the Tipsy Minstrel, who already gets the DM's notes by the DM's choice.
      const mayKnow = wantsNotes ? known : known.filter((e) => e.visibility !== 'dm');
      const remembered = buildMemoryPackage({
        entries: mayKnow,
        // Links the DM's notes gave may be secret even between two entries the table knows: the brief only, never a
        // tale, the Tipsy Minstrel's included.
        relations: kind === 'dm-only' ? knownRelations : knownRelations.filter((r) => !r.fromNotes),
        notes: notes.join('\n'),
        role: kind === 'dm-only' ? 'brief' : 'tale',
        excludeFirstRecording: recording.id,
      }).lines;
      gmNotes ??= wantsNotes ? deps.records.gmNotes(recording.campaignId) : undefined;
      const gm = wantsNotes ? await gmNotes : undefined;
      return {
        storyteller,
        taleLength: settings.tale.length,
        taleContent: settings.tale.content,
        ...(gm ? { gmNotes: gm } : {}),
        ...(remembered.length > 0 ? { memory: remembered } : {}),
      };
    };

    /**
     * The memory step's second look (0.8.3): what the notes name that the answer has no entry for is asked for once more,
     * narrowly; what is still missing is filled from the notes' own words. The 30-entry cap holds.
     */
    const fillMemoryGaps = async (
      entries: MemoryUpdate[],
      notes: readonly string[],
      /** What earlier batches of the same session already answered (a long session goes in batches). */
      earlier: readonly MemoryUpdate[] = [],
    ): Promise<MemoryUpdate[]> => {
      const parsed = notes.map((n) => parseNotes(n)).filter((n): n is StructuredNotes => !!n);
      let missing = missingFromMemory(namedInNotes(mergeNotes(parsed)), known, [
        ...earlier,
        ...entries,
      ]).slice(0, Math.max(0, MEMORY_MAX_UPDATES - entries.length));
      if (missing.length === 0) return entries;
      const out = [...entries];
      try {
        const answer = await scribeLadder!.ask(
          buildGapMemoryPrompt(
            notes,
            missing.map((m) => m.name),
          ),
          (a) => (parseMemoryAnswer(stripThinking(a)) ? undefined : 'unreadable'),
        );
        const asked = parseMemoryAnswer(stripThinking(answer))?.entries ?? [];
        // Only what was asked for, and only with words the notes hold: a gist naming anything else is not taken.
        const text = notes.join('\n');
        for (const u of asked) {
          if (!missing.some((m) => keyOf(m.name) === keyOf(u.name) || nearMiss(m.name, u.name)))
            continue;
          if (ungroundedInTale(u.gist, text, [u.name]).length > 0) continue;
          out.push(u);
        }
      } catch (error) {
        log(`${recording.id}: memory gap check failed, filling from the notes: ${String(error)}`);
      }
      missing = missingFromMemory(missing, known, [...earlier, ...out]);
      for (const m of missing)
        if (out.length < MEMORY_MAX_UPDATES) out.push(groundedFallbackUpdate(m));
      return out;
    };

    const connect = async (
      touched: readonly MemoryEntry[],
      all: readonly MemoryEntry[],
    ): Promise<ConnectionsAnswer> => {
      const none: ConnectionsAnswer = { same: [], related: [] };
      // A link from the DM's notes is not one the table has learned: the step may still find it, and so teach it.
      const linked = new Set(
        knownRelations.filter((r) => !r.fromNotes).map((r) => `${r.fromId}|${r.toId}`),
      );
      const pairs = pickConnectionPairs(touched, all, linked);
      if (pairs.length === 0) return none;
      const prompt = buildConnectionsPrompt(pairs);
      try {
        const read = (a: string) => parseConnectionsAnswer(stripThinking(a), pairs);
        const answer = scribeLadder
          ? read(await scribeLadder.ask(prompt, (a) => (read(a) ? undefined : 'unreadable')))
          : read(await models.scribe(prompt));
        if (!answer) throw new Error('the model did not answer in the connections format');
        log(
          `${recording.id}: connections: ${pairs.length} pairs asked, ${answer.same.length} may be the same, ${answer.related.length} linked`,
        );
        return answer;
      } catch (error) {
        bumpRepair('connections-failed');
        log(`${recording.id}: connections step skipped: ${String(error)}`);
        return none;
      }
    };

    const learn = async (notes: readonly string[]): Promise<void> => {
      // A DM-only entry is never shown to this step, not even by name (a name or alias can be the secret): what the
      // model writes back is saved as the table's. Its answers are still matched against DM entries after parsing
      // (applyMemoryUpdate gets every entry), so a DM's term is not duplicated, only never revealed.
      const named = known.filter((e) => e.visibility !== 'dm');
      const shown = buildMemoryPackage({
        entries: named,
        relations: [],
        notes: notes.join('\n'),
        role: 'update',
      }).entries;
      // What the DM opened in Recall since memory last learned: an opened passage no entry names yet is offered to the
      // memory step with the notes, so the trader the DM looked up gets his entry. Only text a table could read.
      const marks = await deps.records.pendingRecallMarks(recording.campaignId);
      const looked = marks.passages.map(
        (p) => `- ${p.label}: ${p.text.replace(/\s+/g, ' ').trim()}`,
      );
      const recalled =
        looked.length > 0
          ? [
              `Passages the DM looked up in Recall (they may name someone or something worth keeping):\n${looked.join('\n')}`,
            ]
          : [];
      const context = { campaignName: campaignName ?? undefined };
      const promptFor = (batch: readonly string[], entries: readonly MemoryEntry[]): string =>
        buildMemoryPrompt([...batch, ...recalled], entries, context);
      // A long session's notes do not fit one prompt (0.8.3: 23,000 words overflowed an 8k window and the session
      // taught memory nothing). They go in batches that leave the answer room, in order, each one shown what the
      // batches before it learned; a batch the model still refuses as too long is halved and asked again.
      const batches = packMemoryBatches(
        notes,
        (batch) => estimateTokens(promptFor(batch, shown)) + MEMORY_ANSWER_TOKENS <= window,
      );
      if (batches.length > 1) bumpRepair('memory-batches', batches.length);
      const entries: MemoryUpdate[] = [];
      const answeredRelations: MemoryRelation[] = [];
      let answered = 0;
      let skippedBatches = 0;
      let lastError: unknown;
      let provisionalId = 0;
      const shownSoFar = (batch: readonly string[]): MemoryEntry[] => {
        if (entries.length === 0) return shown;
        const { changed } = planMemoryUpdate(named, entries, {
          recordingId: recording.id,
          now: now(),
          newId: () => `provisional-${provisionalId++}`,
        });
        const merged = new Map(named.map((e) => [e.id, e]));
        for (const e of changed) merged.set(e.id, e);
        return buildMemoryPackage({
          entries: [...merged.values()],
          relations: [],
          notes: batch.join('\n'),
          role: 'update',
        }).entries;
      };
      const askBatch = async (batch: string[]): Promise<void> => {
        const prompt = promptFor(batch, shownSoFar(batch));
        let answer: MemoryAnswer | undefined;
        try {
          // An answer that is not entries or NONE is asked for once more; after that, this batch teaches nothing.
          answer = scribeLadder
            ? parseMemoryAnswer(
                stripThinking(
                  await scribeLadder.ask(prompt, (a) =>
                    parseMemoryAnswer(stripThinking(a)) ? undefined : 'unreadable',
                  ),
                ),
              )
            : (parseMemoryAnswer(stripThinking(await models.scribe(prompt))) ??
              parseMemoryAnswer(stripThinking(await models.scribe(prompt))));
        } catch (error) {
          const halves = isContextOverflow(error) ? splitMemoryBatch(batch) : undefined;
          if (halves) {
            bumpRepair('memory-split');
            for (const h of halves) await askBatch(h);
            return;
          }
          lastError = error;
          bumpRepair('memory-skipped');
          skippedBatches++;
          log(`${recording.id}: one part of the memory step failed: ${String(error)}`);
          return;
        }
        if (!answer) {
          lastError = new Error('the model did not answer in the memory format');
          bumpRepair('memory-skipped');
          skippedBatches++;
          return;
        }
        answered++;
        entries.push(
          ...(scribeLadder ? await fillMemoryGaps(answer.entries, batch, entries) : answer.entries),
        );
        answeredRelations.push(...answer.relations);
      };
      for (const b of batches) await askBatch(b);
      if (answered === 0)
        throw lastError ?? new Error('the model did not answer in the memory format');
      const { changed, suggestions } = planMemoryUpdate(known, entries, {
        recordingId: recording.id,
        now: now(),
        newId: randomUUID,
      });
      // A relation's ends are matched against every entry there is, the DM's own included (as the update is).
      const everyone = new Map(known.map((e) => [e.id, e]));
      for (const e of changed) everyone.set(e.id, e);
      // The end of the movie (0.8.3): what this session touched, against older entries that look related. A failure
      // here is counted and logged, never a reason to lose what the session taught.
      const connected = await connect(changed, [...everyone.values()]);
      const relations = resolveRelations(
        [...everyone.values()],
        [...answeredRelations, ...connected.related],
      );
      // A session that teaches memory nothing is rare (something of note happens at every table), so it always says
      // why, in the job's repairs where `vtt-admin` shows it (Andy, 2026-12-11).
      if (changed.length === 0 && relations.length === 0) {
        const thin = notes.every((n) =>
          /^(nothing of note\.?)?$/i.test(n.replace(/^#.*$/gm, '').trim()),
        );
        const reason = thin
          ? 'the notes held nothing of note (a short or quiet session)'
          : suggestions.length > 0
            ? `every name it found is waiting for the DM to check (${suggestions.length} near-miss names)`
            : skippedBatches > 0
              ? `${skippedBatches} of ${batches.length} parts of the session could not be read`
              : 'the model found nothing new or changed to keep';
        bumpRepair('memory-empty');
        seen.memoryNote = `taught memory nothing: ${reason}`;
        log(`${recording.id}: WARNING campaign memory learned nothing: ${reason}`);
      } else if (skippedBatches > 0)
        seen.memoryNote = `${skippedBatches} of ${batches.length} parts of the session taught memory nothing (their model calls failed)`;
      // Duplicates made in earlier sessions (0.8.3): every entry against every other, no model call. The store keeps one
      // suggestion per entry and name, so a pair already offered (or dismissed) is not offered again.
      const duplicates = findDuplicateEntries([...everyone.values()]);
      await deps.records.saveMemory(recording.campaignId, recording.id, changed, now(), {
        relations,
        suggestions: [
          ...suggestions,
          ...duplicates,
          ...connected.same.flatMap(([a, b]) => foldSuggestion(a, b) ?? []),
        ],
      });
      await deps.records.promoteRecallMarks(marks.markIds, now());
      log(
        `${recording.id}: campaign memory: ${changed.length} entries new or changed, ${relations.length} relations, ${suggestions.length} names to check`,
      );
    };

    // The scribe's notes are taken once per stretch of recording and shared by every summary of it. With
    // chapters, each chapter is one stretch and the whole session is their notes in order; without, the
    // session is one stretch. Taken only when a summary still needs them, so a finished job re-run costs nothing.
    // The notes of the whole session are also stored, for the Game Master to read (below). A job that died
    // mid-way still takes them again: the stored copy is for reading, the transcripts (the slow part) are kept.
    const models: SummaryModels = {
      scribe: gated(providers.generate.call),
      bard: gated(providers.story.call),
    };
    // The repair ladders (0.8.3): this attempt of the job starts one model later than the one before it, so five attempts
    // are five different things. A remote or cloud backend is the first model, kept as it is, and the local ones follow it.
    const startRung = Math.max(0, job.attempts - 1);
    const ladderFor = (
      role: 'scribe' | 'story',
      later = 0,
      localAllowed = true,
    ): Ladder | undefined => {
      const local = deps.rungs?.[role] ?? [];
      if (local.length === 0) return undefined;
      const held = (r: Rung): Rung => ({
        model: r.model,
        generate: async (prompt, sampling) => {
          await deps.gate?.();
          return r.generate(prompt, sampling);
        },
      });
      // A remote backend's own models come first (0.8.3): the configured one, then `ai.llm.fallback-models`, each asked
      // with the ladder's sampling. A model that chokes on this session moves the ladder to the next model on the same
      // remote; local CPU is reached only when every remote model has choked (a remote that stops answering is the
      // failover's business, inside each call). Claude and OpenAI are one remote rung each.
      const remoteModels = providers.remote;
      const remote: Rung[] =
        settings.llm.kind === 'local'
          ? []
          : remoteModels
            ? remoteModels.models.map((model) => ({
                model,
                generate: (prompt: string, sampling?: Sampling) =>
                  (role === 'scribe' ? remoteModels.scribe : remoteModels.story).call({
                    prompt,
                    model,
                    sampling: sampling ?? (role === 'scribe' ? SCRIBE_SAMPLING : BARD_SAMPLING),
                  }),
              }))
            : [
                {
                  model: `${settings.llm.kind} model`,
                  generate: (prompt: string) =>
                    (role === 'scribe' ? models.scribe : models.bard)(prompt),
                },
              ];
      // With the fallback off the operator has said "wait for the remote, never local" (a slow CPU would take days): when
      // every remote model chokes, the call fails and the job's retry tries the remote again, instead of local CPU.
      const all = [
        ...remote,
        ...(remote.length > 0 && (!settings.fallback.enabled || !localAllowed) ? [] : local),
      ].map(held);
      // Where this attempt starts, and the reviewer one model further on, stay among the remote's models when there are
      // any: a retry or a second opinion is never a reason to drop to local CPU.
      const last = remote.length > 0 ? remote.length - 1 : all.length - 1;
      const first = Math.min(startRung + later, last);
      const ladder = createLadder(all, {
        startRung: first,
        // A model that chokes on two asks of this job is not asked again in it (0.8.3); with a remote, the start only
        // moves among the remote's own models.
        retireAfter: LADDER_RETIRE_AFTER,
        ...(remote.length > 0 ? { retireWithin: remote.length } : {}),
        base: role === 'scribe' ? SCRIBE_SAMPLING : BARD_SAMPLING,
        log: (line) => log(`${recording.id}: ${line}`),
        detail: (line) => (deps.detail ?? log)(`${recording.id}: ${line}`),
      });
      seen.ladders.push(ladder);
      return ladder;
    };
    const scribeLadder = ladderFor('scribe');
    const storyLadder = ladderFor('story');
    // The review is optional (a failed one changes nothing), so with a remote it never costs a local CPU run (0.8.3).
    const reviewLadder = ladderFor('story', 1, false);
    // Names the table knows, so the grounding checks never take the table's own words for inventions.
    const knownNames = [
      ...utterances.map((u) => u.speaker.name),
      ...vocabulary.flatMap((v) => [v.term, ...v.aliases]),
      ...known.flatMap((e) => [e.name, ...e.aliases]),
      ...plan.map((p) => p.subject),
    ].filter((n) => n !== '');
    // The notes cut down to fit the window are made once and shared by every summary of the recording (the tale, each
    // character's, the brief): the same notes, so the same shorter notes. The model calls go to the first summary.
    const fitted = new Map<string, Promise<FitResult>>();
    const credited = new Set<string>();
    const fit = async (notes: string[]): Promise<FitResult> => {
      const key = notes.join('\u0000');
      let result = fitted.get(key);
      if (!result) {
        // The shortening call takes the same repair ladder as the notes it shortens (0.8.5): before, it went straight
        // to the primary model, so a model that kept refusing the recap failed the job while its neighbours were idle.
        result = fitNotes(
          scribeLadder
            ? (prompt) => scribeLadder.ask(prompt).then(stripThinking)
            : async (prompt) => stripThinking(await models.scribe(prompt)),
          notes,
          {
            context: plan.find((p) => p.kind === 'session')?.context ?? {},
            window,
          },
        );
        fitted.set(key, result);
      }
      const done = await result;
      if (credited.has(key)) return { notes: done.notes, modelCalls: 0 };
      credited.add(key);
      return done;
    };
    const chapters = plan.filter((p) => p.kind === 'chapter');
    const byChapter =
      chapters.length > 0 &&
      chapters.reduce((n, c) => n + c.utterances.length, 0) === utterances.length;
    let uncounted = 0; // note-taking calls not yet attributed to a stored summary
    const taken = new Map<string, Promise<string[]>>();
    const notesOf = (
      key: string,
      lines: Utterance[],
      context: SummaryContext,
      maxWords?: number,
    ): Promise<string[]> => {
      let notes = taken.get(key);
      if (!notes) {
        log(`${recording.id}: taking notes${key ? ` (part ${key})` : ''}`);
        notes = (async () => {
          // Pieces an earlier attempt already read are not read again (0.8.5). Without this, a session with no pause
          // and no scene has no checkpoint at all: a job that dies at hour five starts its note-taking from the top.
          const saved = await deps.records.listNotesChunks(recording.id, key);
          const result = await takeNotes(models.scribe, lines, {
            context,
            maxWords,
            llm: settings.llm,
            ...(scribeLadder ? { ladder: scribeLadder, known: knownNames } : {}),
            ...(saved.length > 0
              ? { resume: new Map(saved.map((c) => [c.index, { hash: c.hash, notes: c.notes }])) }
              : {}),
            onChunk: (chunk) => deps.records.putNotesChunk(recording.id, key, chunk),
          });
          uncounted += result.modelCalls;
          return result.notes;
        })();
        taken.set(key, notes);
      }
      return notes;
    };
    // A retry after the notes were stored starts from them: taking them again is most of the hour (0.6.4 did, three times).
    if (byChapter) {
      const stored = await deps.records.getSummary(recording.id, 'notes', '');
      if (stored) {
        for (const [key, notes] of parseStoredNotes(stored.text)) {
          if (chapters.some((c) => c.subject === key)) taken.set(key, Promise.resolve(notes));
        }
      }
      // A finer-grained version of the same idea (0.6.5 interim reliability fix, 2026-11-27): the combined
      // notes above exist only once every chapter has succeeded. A job that dies partway through a long,
      // many-chapter recording resumes from here instead — each chapter's notes, cached as soon as they're
      // taken (below), separate from `summaries` so a half-finished chapter is never visible through the
      // records API.
      for (const c of chapters) {
        if (taken.has(c.subject)) continue;
        const cached = await deps.records.getChapterNotesCache(recording.id, c.subject);
        if (cached !== undefined) taken.set(c.subject, Promise.resolve([cached]));
      }
    }
    const sessionNotes = async (context: SummaryContext): Promise<string[]> => {
      if (!byChapter) return notesOf('', utterances, context);
      const parts: string[] = [];
      for (const c of chapters) parts.push(...(await notesOf(c.subject, c.utterances, c.context)));
      return parts;
    };

    // The scribe's notes, kept for the Game Master (decided 2026-11-17): players get the tale, the Game Master
    // also gets the plain record it was told from. Stored first, so the note-taking calls are counted here.
    const session = plan.find((p) => p.kind === 'session');
    if (
      session &&
      utterances.length > 0 &&
      !(await deps.records.getSummary(recording.id, 'notes', ''))
    ) {
      // Each chapter is its own stretch, capped on its own (`takeNotes`); concatenated, several chapters can
      // each reach that cap and together run well past it. Share the whole session's word budget across them
      // instead, so the stored notes stay near one cap rather than `chapters.length` of them.
      const chapterMaxWords =
        chapters.length > 0
          ? Math.max(300, Math.round(NOTES_MAX_WORDS / chapters.length))
          : undefined;
      const parts: { title?: string; notes: string[] }[] = [];
      if (byChapter) {
        for (let i = 0; i < chapters.length; i += CHAPTER_CONCURRENCY) {
          const batch = chapters.slice(i, i + CHAPTER_CONCURRENCY);
          const batchParts = await Promise.all(
            batch.map(async (c) => {
              const alreadyCached = taken.has(c.subject);
              const notes = await notesOf(c.subject, c.utterances, c.context, chapterMaxWords);
              if (!alreadyCached) {
                await deps.records.putChapterNotesCache(
                  recording.id,
                  c.subject,
                  notes.join('\n\n'),
                );
              }
              log(`${recording.id}: chapter ${c.subject} notes ready`);
              return {
                title: `Part ${c.subject}${c.context.chapter?.title ? `: ${c.context.chapter.title}` : ''}`,
                notes,
              };
            }),
          );
          parts.push(...batchParts);
        }
      } else {
        parts.push({ notes: await sessionNotes(session.context) });
      }
      await deps.records.putSummary({
        recordingId: recording.id,
        kind: 'notes',
        subject: '',
        visibility: 'dm',
        text: formatNotes(parts),
        modelCalls: uncounted,
        createdAt: now(),
      });
      uncounted = 0;
    }

    // How each linked character came out of it: read once, from the snapshots, so a retry words the same thing.
    const histories = await deps.records.characterStates(recording.id);
    // A sheet is read whether or not its player came. Someone who said nothing this session is not offered to a tale,
    // or the tale (and its fact check, which is shown the hint) would put them in a session they missed.
    const spoke = new Set(utterances.map((u) => u.speaker.id));
    // Portraits are a nicety: a tale is never held up, or failed, for want of one.
    const speakers = new Map<string, string>();
    for (const u of utterances) speakers.set(u.speaker.id, u.speaker.name);
    let portrait: TaleLines = { own: new Map(), session: [] };
    let played: PortraitCharacter[] = [];
    if (deps.portraits) {
      try {
        const players = new Set(await deps.records.playerIds(recording.campaignId));
        played = whoPlayed(
          new Map([...speakers].filter(([id]) => players.has(id))),
          await deps.portraits.campaignCharacters(recording.campaignId),
        );
        portrait = await taleLines(deps.portraits, played, recording.id, now());
        const earlier = (await deps.records.listRecordingsForCampaign(recording.campaignId))
          .filter((r) => r.startedAt < recording.startedAt)
          .sort((a, b) => b.startedAt - a.startedAt)
          .map((r) => r.id);
        await nudgeThin(deps.portraits, played, recording.id, earlier, now());
      } catch (error: unknown) {
        log(`${recording.id}: portraits could not be read: ${String(error)}`);
      }
    }
    // Two players under one name share one tale: neither's habits go into it, or the other reads them as their own.
    const ownLines = (subject: string): string[] => {
      const named = played.filter((c) => speakers.get(c.userId) === subject);
      return named.length === 1 ? (portrait.own.get(named[0]!.id) ?? []) : [];
    };
    const portraitFor = (kind: SummaryKind, subject: string): Partial<SummaryContext> => {
      const lines =
        kind === 'session' ? portrait.session : kind === 'character' ? ownLines(subject) : [];
      return lines.length ? { portrait: lines } : {};
    };
    /** The session's tale tells of everyone there; a character's own tale of that character; nothing else is told. */
    const hintsFor = (kind: SummaryKind, subject: string) => {
      if (kind === 'session') return stateHints(histories.filter((h) => spoke.has(h.userId)));
      if (kind !== 'character') return {};
      const named = histories.filter((h) => h.name === subject);
      if (named.length) return stateHints(named);
      // The transcript may use another name for them: fall back to whose account spoke under this one.
      const speakers = new Set(
        utterances.filter((u) => u.speaker.name === subject).map((u) => u.speaker.id),
      );
      return stateHints(histories.filter((h) => speakers.has(h.userId)));
    };

    for (const { kind, subject, visibility, utterances: covered, context } of plan) {
      if (await deps.records.getSummary(recording.id, kind, subject)) continue;
      if (covered.length === 0) {
        // A session with no speech is a result, not a failure; don't ask a model to invent one.
        await deps.records.putSummary({
          recordingId: recording.id,
          kind,
          subject,
          visibility,
          text: NO_SPEECH_TEXT,
          modelCalls: 0,
          createdAt: now(),
        });
        continue;
      }
      log(`${recording.id}: writing ${kind}${subject ? ` (${subject})` : ''} summary`);
      const notes =
        kind === 'chapter'
          ? await notesOf(byChapter ? subject : `chapter ${subject}`, covered, context)
          : await sessionNotes(context);
      const result = await writeFromNotes(models, notes, {
        kind,
        context: {
          ...context,
          ...(await telling(kind, notes)),
          ...hintsFor(kind, subject),
          ...portraitFor(kind, subject),
        },
        llm: settings.llm,
        fallbackEnabled: settings.fallback.enabled,
        fit,
        ...(scribeLadder ? { ladder: scribeLadder, known: knownNames } : {}),
        ...(storyLadder ? { storyLadder } : {}),
        ...(reviewLadder ? { reviewLadder } : {}),
      });
      // A session's tale without a heading gets one (0.8.5). Never a reason to fail a job whose tale is written.
      let { text } = result;
      let titleCalls = 0;
      if (kind === 'session') {
        try {
          ({ text, modelCalls: titleCalls } = await titleTale(models.bard, text));
        } catch (error: unknown) {
          log(`${recording.id}: the session was not given a title: ${String(error)}`);
        }
      }
      const modelCalls = result.modelCalls + titleCalls + uncounted;
      uncounted = 0;
      await deps.records.putSummary({
        recordingId: recording.id,
        kind,
        subject,
        visibility,
        text,
        modelCalls,
        createdAt: now(),
      });
    }

    // Last, and never a reason to fail a job whose tales are written: teach the memory from this session's notes.
    if (
      memoryOn &&
      session &&
      utterances.length > 0 &&
      !(await deps.records.memoryApplied(recording.id))
    ) {
      // A lost memory step is asked for once more before it is given up on (0.8.5): the ladder inside it climbs
      // models and sampling, so a second pass is for what the model cannot fix (a dropped connection, a store hiccup).
      // Safe to repeat: `saveMemory` applies a recording once, and nothing is written before it. If the first pass got
      // as far as that write, the session's memory is kept and only the Recall marks were left behind.
      for (let attempt = 1; ; attempt += 1) {
        try {
          await learn(await sessionNotes(session.context));
          break;
        } catch (error: unknown) {
          // A check that fails too (the database is what dropped) is no proof of a save: ask again. Repeating is
          // safe, because `saveMemory` applies a recording once.
          if (await deps.records.memoryApplied(recording.id).catch(() => false)) {
            log(
              `${recording.id}: campaign memory saved, but its Recall marks were not promoted: ${String(error)}`,
            );
            break;
          }
          if (attempt >= MEMORY_STEP_ATTEMPTS) {
            // Never silent (0.8.3): the job's repairs say so, and `vtt-admin` shows it.
            bumpRepair('memory-lost');
            seen.memoryNote = `memory not updated: ${String(error).slice(0, 200)}`;
            log(`${recording.id}: campaign memory not updated: ${String(error)}`);
            break;
          }
          bumpRepair('memory-retried');
          log(
            `${recording.id}: campaign memory failed, asking again: ${String(error).slice(0, 200)}`,
          );
        }
      }
    }

    // Cross-session links in the DM's brief (0.8.4): built from memory as this session left it, no model call. Never
    // a reason to fail a job whose brief is written; the Chronicler's own words are left as they are.
    const briefPlan = plan.find((p) => p.kind === 'dm-only');
    if (memoryOn && briefPlan && utterances.length > 0) {
      await addEarlierLinksToBrief(deps.records, {
        recordingId: recording.id,
        campaignId: recording.campaignId,
        subject: briefPlan.subject,
        known,
        knownRelations,
      })
        .then((n) => {
          if (n > 0) log(`${recording.id}: DM brief: ${n} links to earlier sessions`);
        })
        .catch((error: unknown) => {
          log(`${recording.id}: DM brief: links to earlier sessions not added: ${String(error)}`);
        });
    }

    await deps.records.setRecordingStatus(recording.id, 'processed');
    // A portrait is never a reason to fail, or run again, a job whose tales are written.
    await deps.enqueuePortraitPlay?.(recording.id).catch((error: unknown) => {
      log(`${recording.id}: the look at what the characters did was not queued: ${String(error)}`);
    });
    // Tell the table. A failure here must not fail (and so re-run) a job that has just succeeded.
    await deps.records.notifySummaryReady(recording.id, now()).catch((error: unknown) => {
      log(`${recording.id}: could not store the "summary ready" notification: ${String(error)}`);
    });
    log(`${recording.id}: processed (${formatTranscript(utterances).length} transcript lines)`);
  };

  return {
    run: async (job: Job) => {
      // What Claude was asked, summed over the whole job (all calls), recorded even when the job fails: the tokens
      // were spent either way.
      let used: LlmUsage | undefined;
      const onUsage = (u: {
        model: string;
        inputTokens: number;
        outputTokens: number;
        costUsd?: number;
      }): void => {
        used = {
          model: u.model,
          inputTokens: (used?.inputTokens ?? 0) + u.inputTokens,
          outputTokens: (used?.outputTokens ?? 0) + u.outputTokens,
          calls: (used?.calls ?? 0) + 1,
          ...(u.costUsd !== undefined || used?.costUsd !== undefined
            ? { costUsd: (used?.costUsd ?? 0) + (u.costUsd ?? 0) }
            : {}),
        };
      };
      // Which models did the work, recorded even when the job fails: the settings and any fallback are known by then.
      const seen: {
        settings?: AiSettings;
        fellBack: Set<'transcription' | 'llm'>;
        ladders: Ladder[];
        repairs: Record<string, number>;
        memoryNote?: string;
      } = {
        fellBack: new Set(),
        ladders: [],
        repairs: {},
      };
      try {
        await runJob(job, seen, onUsage);
      } finally {
        if (seen.settings) {
          await deps.records
            .setJobModels(
              job.id,
              withRepairs(
                describeJobModels(
                  seen.settings,
                  deps.localModelNames ?? { llm: 'the local model' },
                  [...seen.fellBack],
                ),
                seen.ladders,
                seen.repairs,
                seen.memoryNote,
              ),
            )
            .catch((error: unknown) => {
              log(`${job.recordingId}: could not record which models were used: ${String(error)}`);
            });
        }
        if (used) {
          await deps.records.addJobUsage(job.id, used).catch((error: unknown) => {
            log(`${job.recordingId}: could not record Claude usage: ${String(error)}`);
          });
        }
      }
    },

    onGiveUp: async (job, error) => {
      if (!job.recordingId) return;
      await deps.records.setRecordingStatus(job.recordingId, 'failed');
      // The DM is told, unless the operator cancelled it on purpose (second review, 2026-12-12).
      if (error !== CANCELLED_MESSAGE)
        await deps.records.notifyProcessingFailed?.(job.recordingId, now()).catch((e: unknown) => {
          log(
            `${job.recordingId}: could not store the "processing failed" notification: ${String(e)}`,
          );
        });
    },
  };
}
