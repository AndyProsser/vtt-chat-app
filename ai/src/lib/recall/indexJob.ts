import type { AiSettings } from '@vtt-chat-app/shared';

import type { JobQueue } from '../jobs/queue.js';
import type { JobHandler } from '../jobs/worker.js';
import type { Job } from '../../types/index.js';
import { chunkMarkdown, chunkTranscript } from './chunk.js';
import {
  chatDrafts,
  dmNotesDrafts,
  handoutDrafts,
  loreDrafts,
  splitPdfPages,
  taleDrafts,
  type Draft,
  type PdfPages,
} from './drafts.js';
import { EMBED_BATCH, RECALL_DIMENSIONS, type Embedder } from './embeddings.js';
import type { PassageScope, PassageStore } from './passageStore.js';
import type { RecallSources, RecordingParts } from './sources.js';

/**
 * The bulk indexer (0.8.0, Recall): a processed session, or a whole campaign (the upgrade's backfill, a re-embed after
 * the model changed, a PDF uploaded). Live writes (a chat line, a notes save) are the backend's (`LiveIndex`).
 * Key rule 2 (Andy, 2026-12-05): on the server's own CPU it waits while anyone is in voice; on a remote it carries on.
 */
export const INDEX_PASSAGES_JOB = 'index-passages';
/**
 * The small one (final review): DM Notes and handouts with their PDFs, after one of them changed. A whole-campaign job
 * would re-embed every session for one notes save, hours on a no-AVX CPU.
 */
export const INDEX_FILES_JOB = 'index-campaign-files';
/**
 * The 0.8.2 upgrade: a campaign indexed before tales were passages (and before chat knew its session) gets its tales and
 * chat written once, not a whole re-embed of its sessions.
 */
export const INDEX_TALES_JOB = 'index-tales';
/** A job handed back because people are in voice is tried again this much later. */
export const VOICE_DEFER_MS = 300_000;

/** Thrown inside a job to hand it back (the server's CPU is busy with a game); caught by `run`. */
class Deferred extends Error {}
/** How often a waiting job looks again for the voice room to empty. */
const VOICE_RECHECK_MS = 30_000;

export interface IndexPassagesDeps {
  passages: PassageStore;
  sources: RecallSources;
  /** A fresh embedder for each job (it probes the remote). */
  embedder: () => Promise<Embedder>;
  settings: () => Promise<AiSettings>;
  /** The text of an uploaded PDF, by its media id; may throw (a broken PDF never fails the job). */
  pdfText: (mediaId: string) => Promise<string>;
  /** Links memory entries to the passages that name them once a job has written (0.8.2); a failure is only logged. */
  evidence?: { refresh(campaignId: string): Promise<unknown> };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
  /**
   * Hands the job back to run again at `runAfter` (the worker re-queues it). With it, a job never sleeps while holding
   * the one worker: other campaigns' sessions keep moving during someone's game night. Without it (tests), it waits.
   */
  defer?: (job: Job, runAfter: number) => Promise<void>;
}

const hms = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${mm}:${ss}`;
};

export function createIndexPassagesHandler(deps: IndexPassagesDeps): JobHandler {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = deps.log ?? (() => undefined);
  /** What follows any job that wrote passages: the lexeme counts, then the evidence links (never a reason to fail). */
  const refresh = async (campaignId: string): Promise<void> => {
    await deps.passages.refreshLexemes(campaignId);
    await Promise.resolve(deps.evidence?.refresh(campaignId)).catch((error: unknown) =>
      log(`recall: memory evidence not refreshed for ${campaignId}: ${String(error)}`),
    );
  };

  async function run(job: Job): Promise<void> {
    const settings = await deps.settings();
    // Words are indexed whether or not Recall is on (History search reads them); vectors only when it is (0.8.2).
    const meaning = settings.recall.enabled;
    const embedder = meaning ? await deps.embedder() : undefined;
    // Stored under the configured model's name: a remote passed the probe, so its vectors are the same model's
    // even when its tag differs (`nomic-embed-text:v1.5` and `:latest` were identical in the spike). With Recall off
    // nothing is embedded, and the empty name makes switching it on re-embed the campaign.
    const model = meaning ? settings.recall.model : '';

    const quietCpu = async (): Promise<void> => {
      if (embedder?.where !== 'local') return;
      while ((await deps.sources.voiceUsers()) > 0) {
        if (deps.defer) throw new Deferred();
        await sleep(VOICE_RECHECK_MS);
      }
    };
    const embed = async (texts: string[]): Promise<(number[] | null)[]> => {
      if (!embedder) return texts.map(() => null);
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += EMBED_BATCH) {
        await quietCpu();
        out.push(...(await embedder.embedDocuments(texts.slice(i, i + EMBED_BATCH))));
      }
      return out;
    };
    const write = async (campaignId: string, scope: PassageScope, drafts: Draft[]) => {
      // Text already embedded by this model in this scope keeps its vector: only new or changed text goes to the model.
      const known = embedder
        ? await deps.passages.knownEmbeddings(campaignId, scope, model)
        : new Map<string, number[]>();
      const fresh = [...new Set(drafts.map((d) => d.text).filter((t) => !known.has(t)))];
      const made = await embed(fresh);
      fresh.forEach((t, i) => {
        const v = made[i];
        if (v) known.set(t, v);
      });
      const vectors = drafts.map((d) => known.get(d.text) ?? null);
      await deps.passages.replace(
        campaignId,
        scope,
        drafts.map((d, i) => ({
          ...d,
          campaignId,
          embedding: vectors[i]!,
          model: vectors[i] ? model : null,
        })),
      );
    };
    const pdf = async (mediaId: string): Promise<PdfPages> => {
      try {
        return { mediaId, pages: splitPdfPages(await deps.pdfText(mediaId)) };
      } catch (error) {
        log(
          `Recall: a PDF (${mediaId}) could not be read, so only its title is searchable: ${String(error)}`,
        );
        return { mediaId, pages: [] };
      }
    };

    async function indexRecording(recordingId: string): Promise<string | undefined> {
      const parts = await deps.sources.recordingParts(recordingId);
      if (!parts) return undefined;
      const { campaignId, number: n } = parts;
      const base = { recordingId, ref: null, sourceIds: [] as string[] };
      await write(
        campaignId,
        { source: 'transcript', recordingId },
        chunkTranscript(parts.lines).map((w) => ({
          ...base,
          source: 'transcript',
          atMs: w.startMs,
          label: `Session ${n} · ${hms(w.startMs)}`,
          visibility: 'table',
          // What was said is the table's to feed a tale, and the DM's alone to read: players have the tale.
          audience: 'dm',
          sourceIds: w.trackIds,
          text: w.text,
        })),
      );
      const markdown = (
        md: string | null,
        source: 'notes' | 'dm-summary',
        name: string,
        visibility: 'table' | 'dm',
      ) =>
        write(
          campaignId,
          { source, recordingId },
          chunkMarkdown(md ?? '').map((c) => ({
            ...base,
            source,
            atMs: null,
            label: `Session ${n} · ${name}${c.heading ? ` · ${c.heading}` : ''}`,
            visibility,
            audience: 'dm' as const,
            text: c.text,
          })),
        );
      await markdown(parts.notes, 'notes', 'notes', 'table');
      await markdown(parts.dmSummary, 'dm-summary', 'DM brief', 'dm');
      await writeTales(parts);
      // Vectors are missing while Recall is off: say so, so switching it on re-embeds this campaign.
      if (!meaning) await deps.sources.setIndexState(campaignId, '', RECALL_DIMENSIONS, now());
      return campaignId;
    }

    async function writeTales(parts: RecordingParts): Promise<void> {
      await write(
        parts.campaignId,
        { source: 'tale', recordingId: parts.recordingId },
        taleDrafts(parts.number, parts.tales).map((d) => ({
          ...d,
          recordingId: parts.recordingId,
        })),
      );
    }

    /** DM Notes and handouts, read after the voice gate so what is written is what is there now. */
    async function indexFiles(campaignId: string): Promise<boolean> {
      await quietCpu();
      const parts = await deps.sources.campaignParts(campaignId);
      if (!parts) return false;
      const notesPdfs = await Promise.all(parts.dmNoteFileIds.map(pdf));
      await write(campaignId, { source: 'dm-notes' }, dmNotesDrafts(parts.dmNotes, notesPdfs));
      const handouts: Draft[] = [];
      for (const h of parts.handouts) {
        handouts.push(...handoutDrafts(h, await Promise.all(h.pdfMediaIds.map(pdf))));
      }
      await write(campaignId, { source: 'handout' }, handouts);
      await write(
        campaignId,
        { source: 'lore' },
        (parts.lore ?? []).flatMap((s) => loreDrafts(s.id, s.title, s.text)),
      );
      return true;
    }

    async function indexCampaign(campaignId: string): Promise<void> {
      if (!(await indexFiles(campaignId))) return;
      const parts = (await deps.sources.campaignParts(campaignId))!;
      await write(campaignId, { source: 'chat' }, chatDrafts(parts.chat));
      for (const id of parts.recordingIds) await indexRecording(id);
      if (meaning) {
        const vectors = await embed(parts.terms.map((t) => t.text));
        await deps.sources.setTermEmbeddings(
          parts.terms.map((t, i) => ({ id: t.id, embedding: vectors[i]! })),
        );
        // Live writes whose embedding failed (the backend stores them without one) are filled here.
        for (let batch = await deps.passages.missingEmbeddings(campaignId, 64); batch.length > 0;) {
          const filled = await embed(batch.map((b) => b.text));
          await deps.passages.setEmbeddings(
            batch.map((b, i) => ({ id: b.id, embedding: filled[i]!, model })),
          );
          batch = await deps.passages.missingEmbeddings(campaignId, 64);
        }
      }
      await deps.sources.setIndexState(campaignId, model, RECALL_DIMENSIONS, now());
    }

    try {
      if (job.campaignId && job.kind === INDEX_TALES_JOB) {
        const parts = await deps.sources.campaignParts(job.campaignId);
        if (parts) {
          await write(job.campaignId, { source: 'chat' }, chatDrafts(parts.chat));
          for (const id of parts.recordingIds) {
            const rec = await deps.sources.recordingParts(id);
            if (rec) await writeTales(rec);
          }
          await refresh(job.campaignId);
        }
        await deps.sources.setLayout(job.campaignId);
      } else if (job.campaignId && job.kind === INDEX_FILES_JOB) {
        if (await indexFiles(job.campaignId)) await refresh(job.campaignId);
      } else if (job.campaignId) {
        await indexCampaign(job.campaignId);
        await refresh(job.campaignId);
      } else if (job.recordingId) {
        const campaignId = await indexRecording(job.recordingId);
        if (campaignId) await refresh(campaignId);
      }
    } catch (error) {
      if (!(error instanceof Deferred) || !deps.defer) throw error;
      // Each scope is replaced whole, so what was done stays good and the rerun redoes the rest from fresh reads.
      log(
        `recall: people are in voice; ${job.kind} comes back in ${VOICE_DEFER_MS / 60_000} minutes`,
      );
      await deps.defer(job, now() + VOICE_DEFER_MS);
    }
  }

  return { run };
}

/**
 * Queues a whole-campaign index for every campaign never indexed, or indexed with another model or size: the upgrade's
 * backfill and the re-embed after an operator changes the model. Embeddings only, never an AI reprocess. Returns how
 * many it queued (a campaign already queued is not queued twice).
 */
export async function scheduleRecallIndexing(deps: {
  sources: RecallSources;
  queue: Pick<JobQueue, 'enqueue'>;
  settings: AiSettings;
  now: number;
}): Promise<number> {
  const meaning = deps.settings.recall.enabled;
  // With Recall off only a campaign never indexed needs the (words-only) job: the vectors of one that was are kept.
  const whole = await deps.sources.campaignsToIndex(
    meaning ? deps.settings.recall.model : '',
    RECALL_DIMENSIONS,
    { neverOnly: !meaning },
  );
  for (const campaignId of whole)
    await deps.queue.enqueue({ kind: INDEX_PASSAGES_JOB, campaignId }, deps.now);
  // One indexed before the 0.8.2 layout needs only its tales and chat, unless a whole index is coming anyway.
  const upgrade = (await deps.sources.campaignsToUpgrade()).filter((c) => !whole.includes(c));
  for (const campaignId of upgrade)
    await deps.queue.enqueue({ kind: INDEX_TALES_JOB, campaignId }, deps.now);
  return whole.length + upgrade.length;
}
