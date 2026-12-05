import type { AiSettings } from '@vtt-chat-app/shared';

import type { JobQueue } from '../jobs/queue.js';
import type { JobHandler } from '../jobs/worker.js';
import type { Job } from '../../types/index.js';
import { chunkChat, chunkMarkdown, chunkTranscript } from './chunk.js';
import { EMBED_BATCH, RECALL_DIMENSIONS, type Embedder } from './embeddings.js';
import type { PassageInput, PassageScope, PassageStore } from './passageStore.js';
import type { RecallSources } from './sources.js';

/**
 * The bulk indexer (0.8.0, Recall): a processed session, or a whole campaign (the upgrade's backfill, a re-embed after
 * the model changed, a PDF uploaded). Live writes (a chat line, a notes save) are the backend's (`LiveIndex`).
 * Key rule 2 (Andy, 2026-12-05): on the server's own CPU it waits while anyone is in voice; on a remote it carries on.
 */
export const INDEX_PASSAGES_JOB = 'index-passages';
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
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

const hms = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${mm}:${ss}`;
};
const minute = (at: number): string => new Date(at).toISOString().slice(0, 16).replace('T', ' ');

type Draft = Omit<PassageInput, 'campaignId' | 'embedding' | 'model'>;

export function createIndexPassagesHandler(deps: IndexPassagesDeps): JobHandler {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = deps.log ?? (() => undefined);

  async function run(job: Job): Promise<void> {
    const settings = await deps.settings();
    if (!settings.recall.enabled) return;
    const embedder = await deps.embedder();
    // Stored under the configured model's name: a remote passed the probe, so its vectors are the same model's
    // even when its tag differs (`nomic-embed-text:v1.5` and `:latest` were identical in the spike).
    const model = settings.recall.model;

    const quietCpu = async (): Promise<void> => {
      if (embedder.where !== 'local') return;
      while ((await deps.sources.voiceUsers()) > 0) await sleep(VOICE_RECHECK_MS);
    };
    const embed = async (texts: string[]): Promise<number[][]> => {
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += EMBED_BATCH) {
        await quietCpu();
        out.push(...(await embedder.embedDocuments(texts.slice(i, i + EMBED_BATCH))));
      }
      return out;
    };
    const write = async (campaignId: string, scope: PassageScope, drafts: Draft[]) => {
      const vectors = await embed(drafts.map((d) => d.text));
      await deps.passages.replace(
        campaignId,
        scope,
        drafts.map((d, i) => ({ ...d, campaignId, embedding: vectors[i]!, model })),
      );
    };
    const pdf = async (mediaId: string): Promise<string> => {
      try {
        return (await deps.pdfText(mediaId)).trim();
      } catch (error) {
        log(
          `Recall: a PDF (${mediaId}) could not be read, so only its title is searchable: ${String(error)}`,
        );
        return '';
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
            text: c.text,
          })),
        );
      await markdown(parts.notes, 'notes', 'notes', 'table');
      await markdown(parts.dmSummary, 'dm-summary', 'DM brief', 'dm');
      return campaignId;
    }

    async function indexCampaign(campaignId: string): Promise<void> {
      const parts = await deps.sources.campaignParts(campaignId);
      if (!parts) return;
      const none = { recordingId: null, atMs: null, sourceIds: [] as string[] };
      const notesPdfs = (await Promise.all(parts.dmNoteFileIds.map(pdf)))
        .filter(Boolean)
        .join('\n\n');
      await write(
        campaignId,
        { source: 'dm-notes' },
        chunkMarkdown([parts.dmNotes, notesPdfs].filter(Boolean).join('\n\n')).map((c) => ({
          ...none,
          source: 'dm-notes',
          ref: c.heading || null,
          label: `DM Notes${c.heading ? ` · ${c.heading}` : ''}`,
          visibility: 'dm',
          text: c.text,
        })),
      );
      const handouts: Draft[] = [];
      for (const h of parts.handouts) {
        const pdfs = (await Promise.all(h.pdfMediaIds.map(pdf))).filter(Boolean).join('\n\n');
        const tags = h.tags.length ? h.tags.map((t) => `#${t}`).join(' ') : '';
        const text = [h.title, h.body ?? '', pdfs, tags].filter(Boolean).join('\n\n');
        for (const c of chunkMarkdown(text))
          handouts.push({
            ...none,
            source: 'handout',
            ref: h.id,
            label: h.title,
            visibility: h.toParty ? 'table' : 'dm',
            text: c.text,
          });
      }
      await write(campaignId, { source: 'handout' }, handouts);
      await write(
        campaignId,
        { source: 'chat' },
        chunkChat(parts.chat).map((c) => ({
          ...none,
          source: 'chat',
          ref: c.ids[0]!,
          label: `Chat · ${minute(c.at)}`,
          visibility: 'table',
          sourceIds: c.ids,
          text: c.text,
        })),
      );
      for (const id of parts.recordingIds) await indexRecording(id);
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
      await deps.sources.setIndexState(campaignId, model, RECALL_DIMENSIONS, now());
    }

    if (job.campaignId) {
      await indexCampaign(job.campaignId);
      await deps.passages.refreshLexemes(job.campaignId);
    } else if (job.recordingId) {
      const campaignId = await indexRecording(job.recordingId);
      if (campaignId) await deps.passages.refreshLexemes(campaignId);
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
  if (!deps.settings.recall.enabled) return 0;
  const campaigns = await deps.sources.campaignsToIndex(
    deps.settings.recall.model,
    RECALL_DIMENSIONS,
  );
  for (const campaignId of campaigns)
    await deps.queue.enqueue({ kind: INDEX_PASSAGES_JOB, campaignId }, deps.now);
  return campaigns.length;
}
