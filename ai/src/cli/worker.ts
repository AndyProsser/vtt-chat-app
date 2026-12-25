#!/usr/bin/env node
/**
 * The records worker: claims `process-recording` jobs from Postgres and runs them (transcribe →
 * merge → summarise). Configuration is the environment; *where* Whisper and the LLM run (local or a
 * remote OpenAI-compatible server) is the operator's AI setting, read per job from the database.
 *
 *   DATABASE_URL        Postgres (required)
 *   WHISPER_LOCAL_URL   the local Whisper as an OpenAI-compatible server (the Compose bundle's `whisper`), OR
 *   WHISPER_MODEL_FILE        the ggml file the local whisper-server runs (Compose passes the same value to both).
 *                             For `base` and `small` models each window is sent with whisper.cpp's audio context
 *                             sized to it (2 to 3 times faster); other models, and an unset name, get the full 30 s.
 *   WHISPER_FIT_AUDIO_CTX     1 or 0 overrides that choice
 *   WHISPER_BIN / WHISPER_MODEL / WHISPER_THREADS   a local whisper.cpp binary (default whisper-cli)
 *   OLLAMA_URL / OLLAMA_MODEL   the local LLM (default http://127.0.0.1:11434; model required). A model that is
 *                       not in Ollama yet is downloaded at start-up, in the background; summaries wait for it
 *   OLLAMA_STORY_MODEL  the model that tells the tale from the notes (the bard). Unset: OLLAMA_MODEL does both.
 *   OLLAMA_KEEP_ALIVE   how long Ollama keeps the model loaded after a request (e.g. 2m; unset: the
 *                       Ollama server's own setting)
 *   ALLOW_MULTIPLE_WORKERS  1 skips the one-worker-per-database check (unsupported: ROADMAP Stage 20)
 *   WORKER_ID           this worker's stable name (default: the hostname). A restarted worker with the
 *                       same id takes back its own interrupted job at once instead of waiting out the
 *                       5-minute lease; never give two running workers the same id
 *   WHISPER_API_KEY / LLM_API_KEY   only if a remote backend needs one
 *   ANTHROPIC_API_KEY               only for ai.llm.kind claude
 *   OPENAI_API_KEY                  only for ai.llm.kind openai
 *   RECORDINGS_DIR      where the audio files live (needed to delete raw audio)
 *   RECORDING_RETENTION_DAYS   delete the raw audio of processed recordings after this many days
 *                       (0 or unset: keep it for ever; `vtt-admin recording purge` still works)
 *   AUDIO_DISK_PURGE    0 turns off the disk rule: below 10% free on the recordings disk the DM is warned,
 *                       and 3 days later the oldest unconfirmed audio is deleted (under 3% free: no wait)
 *
 *   node ai/dist/cli/worker.js [--once]     --once: drain the queue, then exit
 */
import { reportJobProgress } from '../lib/jobs/jobContext.js';
import {
  BARD_SAMPLING,
  DEFAULT_OLLAMA_URL,
  SCRIBE_SAMPLING,
  type Sampling,
} from '../consts/index.js';
import { mkdtemp, readFile, rm, rmdir, unlink } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';

import { PostgresJobQueue } from '../lib/jobs/postgresQueue.js';
import { waitToBeOnlyWorker } from '../lib/jobs/singleWorker.js';
import { processNext, resolveWorkerId, runWorker } from '../lib/jobs/worker.js';
import {
  holdForModel,
  holdForWhisper,
  keepTrying,
  OllamaModelKeeper,
  WhisperReadiness,
} from '../lib/localAi/keepers.js';
import { createOllamaContextChecker } from '../lib/localAi/contextChecker.js';
import type { OllamaContextStatus } from '../types/localAi.js';
import { createLocalAiReporter, reportWorst, writeLocalAiStatus } from '../lib/localAi/status.js';
import type { GenerateText, TranscribeWav } from '../types/index.js';
import { createOllamaGenerate } from '../lib/ollama.js';
import { buildRungs, parseFallbackModels } from '../lib/quality/rungs.js';
import { ollamaNumCtx } from '../lib/tokenBudget.js';
import { PostgresRecordsStore, createPool } from '../lib/records/postgresRecordsStore.js';
import {
  createProcessRecordingHandler,
  PROCESS_RECORDING_JOB,
} from '../lib/records/processRecording.js';
import {
  createDeleteRecordingHandler,
  createPurgeRecordingHandler,
  DELETE_RECORDING_JOB,
  insideDirectory,
  PURGE_RECORDING_JOB,
  scheduleRetentionPurges,
} from '../lib/records/purgeRecording.js';
import { createTitleTaleHandler, TITLE_TALE_JOB } from '../lib/records/titleJob.js';
import { PORTRAIT_PLAY_JOB, PORTRAIT_READ_JOB } from '../lib/portrait/jobs.js';
import { createPortraitPlayHandler } from '../lib/portrait/playJob.js';
import { PostgresPortraitStore } from '../lib/portrait/postgresStore.js';
import { createPortraitReadHandler } from '../lib/portrait/readJob.js';
import { createQuietGate } from '../lib/records/quietGate.js';
import { createLoreBuildHandler, LORE_BUILD_JOB } from '../lib/lore/buildJob.js';
import { PostgresLoreBuildStore } from '../lib/lore/postgresStore.js';
import type { Ask } from '../lib/lore/ask.js';
import { createLoreLinksHandler, findLinks, LORE_LINKS_JOB } from '../lib/lore/linkJob.js';
import { PostgresLinkStore } from '../lib/lore/linkStore.js';
import { docxText } from '../lib/lore/docx.js';
import { decodeNarration } from '../lib/lore/decode.js';
import { createLoreReadHandler, LORE_READ_JOB } from '../lib/lore/readJob.js';
import { PostgresLoreReadStore } from '../lib/lore/readStore.js';
import { buildJobProviders } from '../lib/providers/fromSettings.js';
import {
  createIndexingEmbedder,
  createIndexPassagesHandler,
  INDEX_FILES_JOB,
  INDEX_TALES_JOB,
  INDEX_PASSAGES_JOB,
  pdfText,
  PostgresEvidenceStore,
  PostgresPassageStore,
  PostgresRecallSources,
  scheduleRecallIndexing,
} from '../lib/recall/index.js';
import { ensureOllamaModel } from '../lib/localAi/ollamaModel.js';
import { createActivityGovernor } from '../lib/records/activityGovernor.js';
import { freePercentOf, sweepDiskPurges } from '../lib/records/diskPurge.js';
import { transcribeTrackFile } from '../lib/records/transcribeTrack.js';
import { createOpenAiTranscribe, fitsAudioContext } from '../lib/providers/openaiCompat.js';
import { transcribeWavWithWhisperCli } from '../lib/whisperCli.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Fitted audio context: the operator's explicit choice, else by the model's name (lib/providers/openaiCompat.ts). */
function fitAudioContext(env: NodeJS.ProcessEnv): boolean {
  if (env.WHISPER_FIT_AUDIO_CTX === '1') return true;
  if (env.WHISPER_FIT_AUDIO_CTX === '0') return false;
  return fitsAudioContext(env.WHISPER_MODEL_FILE);
}

/** How often the worker re-checks Ollama's real context window: cheap, read-only, no job dependency. */
const CONTEXT_CHECK_INTERVAL_MS = 15 * 60_000;

async function main(): Promise<void> {
  // A free connection is waited for 10 s, then it is an error the job's retry handles, not a hang; a transaction left
  // open cannot hold its locks for good. No statement limit: indexing a large campaign may rightly take minutes.
  const pool = createPool(required('DATABASE_URL'), {
    connectionTimeoutMillis: 10_000,
    idle_in_transaction_session_timeout: 300_000,
  });
  const localUrl = process.env.WHISPER_LOCAL_URL;
  const modelPath = localUrl ? '' : required('WHISPER_MODEL');
  const threads = process.env.WHISPER_THREADS ? Number(process.env.WHISPER_THREADS) : undefined;
  // Inside a job, each line is also that job's latest progress (`vtt-admin jobs show`); outside one it is only logged.
  const detail = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);
  const log = (line: string): void => {
    detail(line);
    reportJobProgress(line);
  };

  const once = process.argv.includes('--once');
  const abort = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => abort.abort());

  // One worker per database (jobs/singleWorker.ts). `--once` is a manual run and is not held to it.
  const onlyWorker =
    once || process.env.ALLOW_MULTIPLE_WORKERS === '1'
      ? undefined
      : await waitToBeOnlyWorker(pool, {
          signal: abort.signal,
          log,
          // Postgres dropped the connection holding the lock: finish the job in hand and exit, to be restarted.
          onLost: (error) => {
            log(
              `lost the database connection that keeps this the only worker (${error.message}); stopping`,
            );
            abort.abort();
          },
        });
  if (!once && process.env.ALLOW_MULTIPLE_WORKERS !== '1' && !onlyWorker) {
    await pool.end();
    return;
  }

  // The local AI may not be ready when the worker starts: on a first start the Whisper container is still fetching
  // its model, and the summary model is fetched here (lib/localAi/keepers.ts). Neither holds up start-up; the state
  // goes to the database for the status page and `vtt-admin status`, and a job waits only for the part it needs.
  const reporter = createLocalAiReporter({ write: (status) => writeLocalAiStatus(pool, status) });
  const ollamaUrl = process.env.OLLAMA_URL ?? DEFAULT_OLLAMA_URL;
  const ollamaModel = required('OLLAMA_MODEL');
  // Two roles, one or two models (lib/prompts.ts): the scribe takes the notes, the bard tells the tale from them.
  const storyModel = process.env.OLLAMA_STORY_MODEL || ollamaModel;
  const twoModels = storyModel !== ollamaModel;
  const [reportScribe, reportBard] = reportWorst(reporter.llm, twoModels ? 2 : 1);
  const keeperFor = (model: string, report: typeof reporter.llm): OllamaModelKeeper =>
    new OllamaModelKeeper({ baseUrl: ollamaUrl, model, report, signal: abort.signal, log });
  const modelKeeper = keeperFor(ollamaModel, reportScribe ?? reporter.llm);
  const storyKeeper = twoModels ? keeperFor(storyModel, reportBard ?? reporter.llm) : modelKeeper;
  // The repair ladder's other models (0.8.3): a different family or size to turn to when one misbehaves. They download in the
  // background like the primary, and a job skips one that is not there yet instead of waiting for it.
  const fallbackScribe = parseFallbackModels(process.env.OLLAMA_FALLBACK_MODELS, ollamaModel);
  const fallbackStory = process.env.OLLAMA_STORY_FALLBACK_MODELS
    ? parseFallbackModels(process.env.OLLAMA_STORY_FALLBACK_MODELS, storyModel)
    : parseFallbackModels(process.env.OLLAMA_FALLBACK_MODELS, storyModel);
  const keepers = new Map<string, OllamaModelKeeper>([[ollamaModel, modelKeeper]]);
  keepers.set(storyModel, storyKeeper);
  // A failed call makes a keeper look again, so "not ready" would flip back on a model that is certainly downloaded: once a model
  // has been seen ready it stays available to the ladder.
  const seenReady = new Set<string>();
  const isAvailable = (model: string): boolean => {
    if (seenReady.has(model)) return true;
    if (keeperOf(model).isReady()) seenReady.add(model);
    return seenReady.has(model);
  };
  const keeperOf = (model: string): OllamaModelKeeper => {
    let k = keepers.get(model);
    if (!k) {
      k = keeperFor(model, reporter.llm);
      keepers.set(model, k);
    }
    return k;
  };
  for (const model of new Set([...fallbackScribe, ...fallbackStory])) {
    void keeperOf(model)
      .ensure()
      .catch((error: unknown) => log(`fallback model ${model} is not ready: ${String(error)}`));
  }
  const ollamaGenerate = (model: string, sampling: Sampling): GenerateText =>
    createOllamaGenerate({
      model,
      baseUrl: ollamaUrl,
      // Read fresh per call, not fixed at start-up: a tuned `ai.llm.context` (`vtt-admin status --tune`)
      // takes effect on the very next request, no restart needed. `ollamaNumCtx` also covers a call that
      // lands here by failover while configured for remote/claude/openai — that always gets the measured
      // default (never `undefined`, which would leave Ollama's own uncontrolled default in charge).
      numCtx: async () => ollamaNumCtx((await records.getAiSettings()).llm),
      sampling,
      // A long call on a CPU says it is still going, so a quiet log is never mistaken for a hang.
      onProgress: ({ chars, seconds }) =>
        log(`${model}: still generating, ${chars} characters in ${Math.round(seconds / 60)} min`),
      ...(process.env.OLLAMA_KEEP_ALIVE ? { keepAlive: process.env.OLLAMA_KEEP_ALIVE } : {}),
    });
  const whisperReady = localUrl
    ? new WhisperReadiness({ baseUrl: localUrl, report: reporter.whisper, log })
    : undefined;
  const hold = { signal: abort.signal };

  const localTranscribe = (language: string, prompt?: string): TranscribeWav =>
    localUrl && whisperReady
      ? holdForWhisper(
          createOpenAiTranscribe({
            baseUrl: localUrl,
            model: 'whisper-1',
            language,
            ...(prompt ? { prompt } : {}),
            // The local Whisper is whisper.cpp: have it encode only as much audio as each window holds, when the
            // model is one that was measured to cope (not turbo: it repeats itself).
            fitAudioContext: fitAudioContext(process.env),
          }),
          whisperReady,
          hold,
        )
      : (wav) =>
          transcribeWavWithWhisperCli(wav, wav.replace(/\.wav$/, ''), {
            ...(process.env.WHISPER_BIN ? { bin: process.env.WHISPER_BIN } : {}),
            modelPath,
            ...(threads ? { threads } : {}),
            language,
            ...(prompt ? { prompt } : {}),
          });
  const records = new PostgresRecordsStore(pool);
  const handler = createProcessRecordingHandler({
    records,
    portraits: new PostgresPortraitStore(pool),
    enqueuePortraitPlay: async (recordingId) =>
      void (await queue.enqueue({ kind: PORTRAIT_PLAY_JOB, recordingId }, Date.now())),
    // So a job can say which local model it used (jobs list, status).
    localModelNames: { llm: ollamaModel, ...(twoModels ? { story: storyModel } : {}) },
    // Local AI waits while a table records, when ai.pause-while-recording is on.
    gate: createQuietGate({ records, log }),
    // How many tracks transcribe at once right now: presence-first, CPU load a backup clamp.
    trackConcurrency: createActivityGovernor({ records, settings: records.getAiSettings })
      .trackConcurrency,
    localTranscribe,
    // The bard always gets its own generator: the same model may be both, but it samples differently.
    localGenerate: holdForModel(ollamaGenerate(ollamaModel, SCRIBE_SAMPLING), modelKeeper, hold),
    localStory: holdForModel(ollamaGenerate(storyModel, BARD_SAMPLING), storyKeeper, hold),
    rungs: {
      scribe: buildRungs(
        [ollamaModel, ...fallbackScribe],
        SCRIBE_SAMPLING,
        (model, sampling) => holdForModel(ollamaGenerate(model, sampling), keeperOf(model), hold),
        isAvailable,
      ),
      story: buildRungs(
        [storyModel, ...fallbackStory],
        BARD_SAMPLING,
        (model, sampling) => holdForModel(ollamaGenerate(model, sampling), keeperOf(model), hold),
        isAvailable,
      ),
    },
    transcribeAudioFile: (file, transcribeWav) => transcribeTrackFile(file, transcribeWav),
    env: process.env,
    log,
    detail,
  });

  const queue = new PostgresJobQueue(pool);
  const recordingsDir = process.env.RECORDINGS_DIR;
  const deleteFile = async (file: string): Promise<boolean> => {
    if (!recordingsDir || !insideDirectory(recordingsDir, file)) {
      throw new Error(`refusing to delete ${file}: it is not under RECORDINGS_DIR`);
    }
    try {
      await unlink(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
    // The recording's folder, once it is empty.
    await rmdir(path.dirname(file)).catch(() => undefined);
    return true;
  };
  const purge = createPurgeRecordingHandler({ records, deleteFile, log });
  const removeRecording = createDeleteRecordingHandler({ records, deleteFile, log });
  // Recall (0.8.0): bulk indexing of sessions and campaigns. Uploaded files are read from MEDIA_DIR (mounted read-only
  // into the worker), only by their media id; a missing MEDIA_DIR leaves PDFs unread, never the job failed.
  const recallSources = new PostgresRecallSources(pool);
  const mediaDir = process.env.MEDIA_DIR;
  const indexPassages = createIndexPassagesHandler({
    passages: new PostgresPassageStore(pool),
    evidence: new PostgresEvidenceStore(pool),
    sources: recallSources,
    settings: () => records.getAiSettings(),
    embedder: async () => {
      const settings = await records.getAiSettings();
      // The same-model check against a remote needs the local model; fetch it now rather than wait for the sweep.
      if (settings.recall.enabled)
        await ensureOllamaModel(ollamaUrl, settings.recall.model, { signal: abort.signal });
      return createIndexingEmbedder(settings, { ollamaUrl, log });
    },
    // Never sleep holding the one worker while people play: hand the job back for later (final review).
    defer: async (job, runAfter) =>
      void (await queue.enqueue(
        {
          kind: job.kind,
          ...(job.recordingId ? { recordingId: job.recordingId } : {}),
          ...(job.campaignId ? { campaignId: job.campaignId } : {}),
          runAfter,
          dedupeQueuedOnly: true,
        },
        Date.now(),
      )),
    pdfText: (mediaId) =>
      mediaDir && /^[0-9a-f-]{36}$/i.test(mediaId)
        ? pdfText(path.join(mediaDir, mediaId))
        : Promise.reject(new Error('MEDIA_DIR is not set for the worker')),
    log,
  });
  // A processed session is indexed next, as its own job (a slow embed never holds up the tale). Its words are indexed
  // whether or not Recall is on: History search reads them (0.8.2).
  const thenIndex = (inner: typeof handler): typeof handler => ({
    ...inner,
    run: async (job) => {
      await inner.run(job);
      if (job.recordingId)
        await queue.enqueue(
          { kind: INDEX_PASSAGES_JOB, recordingId: job.recordingId, dedupeQueuedOnly: true },
          Date.now(),
        );
    },
  });
  // Titles for sessions processed before they got one (0.8.5); the session is indexed again with its new heading.
  const titleTale = createTitleTaleHandler({
    records,
    localGenerate: holdForModel(ollamaGenerate(ollamaModel, SCRIBE_SAMPLING), modelKeeper, hold),
    localStory: holdForModel(ollamaGenerate(storyModel, BARD_SAMPLING), storyKeeper, hold),
    gate: createQuietGate({ records, log }),
    env: process.env,
    log,
  });
  // Character portraits (0.9.3): the sheet's writing and what was done at the table, both read by the scribe.
  const portraitDeps = {
    records,
    portraits: new PostgresPortraitStore(pool),
    localGenerate: holdForModel(ollamaGenerate(ollamaModel, SCRIBE_SAMPLING), modelKeeper, hold),
    gate: createQuietGate({ records, log }),
    env: process.env,
    log,
  };
  // Lore Import (0.9.1): the scribe sorts the DM's own material, with the same providers as a session's notes.
  const loreAsk = async (): Promise<Ask> => {
    const providers = buildJobProviders(await records.getAiSettings(), {
      localTranscribe: () => async () => [],
      localGenerate: holdForModel(ollamaGenerate(ollamaModel, SCRIBE_SAMPLING), modelKeeper, hold),
      env: process.env,
    });
    return (prompt) => providers.generate.call(prompt);
  };
  const linkStore = new PostgresLinkStore(pool);
  const loreGate = createQuietGate({ records, log });
  const loreBuild = createLoreBuildHandler({
    store: new PostgresLoreBuildStore(pool),
    ask: loreAsk,
    gate: loreGate,
    log,
    afterCommit: async (campaignId, ask) =>
      void (await findLinks({ store: linkStore, gate: loreGate }, ask, campaignId)),
  });
  const loreLinks = createLoreLinksHandler({
    store: linkStore,
    ask: loreAsk,
    gate: loreGate,
    log,
  });
  const mediaFile = (mediaId: string): string => {
    if (!mediaDir || !/^[0-9a-f-]{36}$/i.test(mediaId))
      throw new Error('MEDIA_DIR is not set for the worker');
    return path.join(mediaDir, mediaId);
  };
  const loreRead = createLoreReadHandler({
    store: new PostgresLoreReadStore(pool),
    after: async (campaignId) =>
      void (await queue.enqueue(
        { kind: INDEX_FILES_JOB, campaignId, dedupeQueuedOnly: true },
        Date.now(),
      )),
    pdfText: async (mediaId) => pdfText(mediaFile(mediaId)),
    docxText: async (mediaId) => docxText(await readFile(mediaFile(mediaId))),
    transcribe: async (mediaId) => {
      const providers = buildJobProviders(await records.getAiSettings(), {
        localTranscribe,
        localGenerate: async () => '',
        env: process.env,
      });
      const gate = createQuietGate({ records, log });
      const dir = await mkdtemp(path.join(tmpdir(), 'vtt-narration-'));
      let segments;
      try {
        // ffmpeg never probes the upload: it is decoded as what it is first, and the rest works from that.
        const audio = path.join(dir, 'narration.wav');
        await decodeNarration(mediaFile(mediaId), audio);
        segments = await transcribeTrackFile(audio, async (wav) => {
          await gate();
          return providers.transcribe.call(wav);
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      return segments
        .map((s) => s.text.trim())
        .filter(Boolean)
        .join(' ');
    },
    log,
  });
  const workerId = resolveWorkerId(process.env, hostname());
  const options = {
    queue,
    workerId,
    handlers: {
      [PROCESS_RECORDING_JOB]: thenIndex(handler),
      [TITLE_TALE_JOB]: thenIndex(titleTale),
      [PORTRAIT_READ_JOB]: createPortraitReadHandler(portraitDeps),
      [PORTRAIT_PLAY_JOB]: createPortraitPlayHandler(portraitDeps),
      [INDEX_PASSAGES_JOB]: indexPassages,
      [INDEX_FILES_JOB]: indexPassages,
      [INDEX_TALES_JOB]: indexPassages,
      [LORE_BUILD_JOB]: loreBuild,
      [LORE_LINKS_JOB]: loreLinks,
      [LORE_READ_JOB]: loreRead,
      [PURGE_RECORDING_JOB]: purge,
      [DELETE_RECORDING_JOB]: removeRecording,
    },
    log,
  };
  const retentionDays = Number(process.env.RECORDING_RETENTION_DAYS ?? 0);
  // The disk rule (decided 2026-11-10): when the recordings disk runs low, warn the DM and then delete the
  // oldest unconfirmed audio. On by default; AUDIO_DISK_PURGE=0 turns it off.
  const diskRule = recordingsDir !== undefined && process.env.AUDIO_DISK_PURGE !== '0';
  const sweep = (): void => {
    // Search: index campaigns never indexed (the upgrade's backfill) or indexed with another model (a re-embed), and
    // make sure the embedding model is present locally (searching always embeds locally). The words are indexed
    // whether or not Recall is on; only the model and the vectors need it.
    records
      .getAiSettings()
      .then(async (settings) => {
        if (settings.recall.enabled)
          await ensureOllamaModel(ollamaUrl, settings.recall.model, { signal: abort.signal });
        const n = await scheduleRecallIndexing({
          sources: recallSources,
          queue,
          settings,
          now: Date.now(),
        });
        if (n > 0) log(`recall: queued indexing for ${n} campaign(s)`);
      })
      .catch((error: unknown) => log(`recall sweep failed: ${String(error)}`));
    scheduleRetentionPurges({ records, queue, days: retentionDays })
      .then((n) => n > 0 && log(`retention: queued ${n} purge(s) of raw audio`))
      .catch((error: unknown) => log(`retention sweep failed: ${String(error)}`));
    if (!diskRule || recordingsDir === undefined) return;
    freePercentOf(recordingsDir)
      .then(async (freePercent) => {
        if (freePercent === undefined) return;
        const done = await sweepDiskPurges({ records, queue, freePercent });
        if (done.notified + done.purged > 0) {
          log(
            `disk ${freePercent.toFixed(1)}% free: warned ${done.notified} DM(s), queued ${done.purged} purge(s)`,
          );
        }
      })
      .catch((error: unknown) => log(`disk sweep failed: ${String(error)}`));
  };
  /**
   * Whether this install will ever use the local LLM: not when summaries go to a remote server and falling back to
   * local is switched off. Then the model is not downloaded (it would be gigabytes nobody uses); a job that needs
   * it after all, because the setting changed, still fetches it on demand.
   */
  const usesLocalLlm = async (): Promise<boolean> => {
    try {
      const ai = await records.getAiSettings();
      return !(ai.llm.kind === 'remote' && ai.llm.url !== null && !ai.fallback.enabled);
    } catch {
      return true; // the database is not ready yet (a first start): assume the default, which is local
    }
  };

  /**
   * How full `ai.llm.context`'s assumption really is, for `vtt-admin status` to grade. Local is always
   * Ollama, checked against the scribe's own model (`ollamaModel`) — a second, separately-configured bard
   * model (`OLLAMA_STORY_MODEL`) is not checked too; most installs use one model for both roles, and
   * combining two checks (as `reportWorst` already does for readiness) is a reasonable follow-up, not done
   * here. `remote` is only opportunistic: it may not be Ollama at all, and a check against it then simply
   * resolves `unreachable: true`, never affecting job processing either way.
   */
  let lastContextCheck: OllamaContextStatus | null = null;
  const checkOllamaContext = async (): Promise<void> => {
    try {
      const ai = await records.getAiSettings();
      if (ai.llm.kind === 'local') {
        reporter.context(
          (lastContextCheck = await createOllamaContextChecker({
            kind: 'local',
            baseUrl: ollamaUrl,
            model: ollamaModel,
          })),
        );
      } else if (ai.llm.kind === 'remote' && ai.llm.url !== null && ai.llm.model !== null) {
        // A remote model that is idle is loaded once to read its real window (its own OLLAMA_CONTEXT_LENGTH, which
        // only a loaded model reports), then the reading is reused for a day: a gaming PC's GPU is not ours to hold.
        reporter.context(
          (lastContextCheck = await createOllamaContextChecker({
            kind: 'remote',
            baseUrl: ai.llm.url,
            model: ai.llm.model,
            probeIfIdle: true,
            previous: lastContextCheck,
          })),
        );
      }
      // claude/openai, or remote with no url/model yet: nothing to check; vtt-admin status handles those
      // kinds from the table/flat default instead.
    } catch (error) {
      log(`checking Ollama's real context window failed: ${String(error)}`);
    }
  };

  try {
    if (once) {
      await checkOllamaContext();
      while (await processNext(options)) {
        /* drain */
      }
    } else {
      log(`records worker started (id ${workerId})`);
      if (retentionDays > 0) {
        log(`raw audio is deleted ${retentionDays} day(s) after a recording is processed`);
      }
      if (diskRule)
        log('raw audio is deleted, after a 3-day warning, when the disk runs below 10% free');
      if (retentionDays > 0 || diskRule) {
        sweep();
        setInterval(sweep, 3_600_000).unref();
      }
      void checkOllamaContext();
      setInterval(checkOllamaContext, CONTEXT_CHECK_INTERVAL_MS).unref();
      if (whisperReady) void keepTrying(whisperReady, { signal: abort.signal });
      void usesLocalLlm().then((wanted) => {
        if (!wanted) {
          log(`summaries use the remote LLM only: not downloading the local model ${ollamaModel}`);
          return undefined;
        }
        // One after the other: two multi-gigabyte downloads at once only slow each other down.
        return keepTrying(modelKeeper, { signal: abort.signal }).then(() =>
          twoModels ? keepTrying(storyKeeper, { signal: abort.signal }) : undefined,
        );
      });
      await runWorker({ ...options, signal: abort.signal });
    }
  } finally {
    // Also when the job loop died (the database went away): the background model checks must not keep a worker
    // alive that no longer takes jobs. It exits, and the service manager starts a fresh one.
    abort.abort();
    await onlyWorker?.release();
    await pool.end();
  }
}

// A promise nothing caught must not end a transcription hours in: log it and carry on (Node's default is to exit).
process.on('unhandledRejection', (reason) => {
  console.error(
    `${new Date().toISOString()} BUG: a promise failed and nothing caught it; still running`,
    reason,
  );
});

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
