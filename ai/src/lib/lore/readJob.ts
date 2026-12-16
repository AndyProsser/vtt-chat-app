/**
 * Lore Import's reading: turns a campaign's uploaded files into text, one source at a time. A file that cannot be read
 * is that source's problem and nobody else's. A picture has no text and is kept for what it is.
 */
import type { JobHandler } from '../jobs/worker.js';
import type { LoreReadStore, ReadResult, SourceFile } from './readStore.js';

export const LORE_READ_JOB = 'lore-read';

export interface LoreReadDeps {
  store: LoreReadStore;
  pdfText: (mediaId: string) => Promise<string>;
  docxText: (mediaId: string) => Promise<string>;
  /** The words of a narration, or '' when nobody speaks in it. */
  transcribe: (mediaId: string) => Promise<string>;
  /** Called once a campaign's files have been read: their text is new to Recall. */
  after?: (campaignId: string) => Promise<void>;
  log?: (message: string) => void;
}

/** The most text kept from one file, in characters: a long book, and a bound on what one row holds. */
const MAX_TEXT_CHARS = 2_000_000;

function textResult(raw: string): ReadResult {
  const text = raw
    .replace(/\r\n?|\f/g, '\n')
    .replaceAll('\u0000', '')
    .slice(0, MAX_TEXT_CHARS)
    .trim();
  return text === '' ? { status: 'no-text' } : { status: 'ready', text };
}

export function createLoreReadHandler(deps: LoreReadDeps): JobHandler {
  async function read(file: SourceFile): Promise<ReadResult> {
    if (file.kind === 'image') return { status: 'no-text' };
    if (!file.mediaId) throw new Error('the file is gone');
    if (file.kind === 'pdf') return textResult(await deps.pdfText(file.mediaId));
    if (file.kind === 'docx') return textResult(await deps.docxText(file.mediaId));
    const heard = textResult(await deps.transcribe(file.mediaId));
    // Not `no-text`: that deletes the audio, and hearing nothing may be Whisper's fault. Failed keeps it, to try again.
    return heard.status === 'ready' ? heard : { status: 'failed' };
  }

  return {
    run: async (job) => {
      if (!job.campaignId) return;
      let ready = false;
      for (const file of await deps.store.waiting(job.campaignId)) {
        let result: ReadResult;
        try {
          result = await read(file);
        } catch (error) {
          deps.log?.(
            `${job.campaignId}: a ${file.kind} source could not be read: ${String(error)}`,
          );
          result = { status: 'failed' };
        }
        await deps.store.finish(file.id, result);
        ready ||= result.status === 'ready';
      }
      if (ready)
        await deps.after?.(job.campaignId).catch((error: unknown) => {
          deps.log?.(`${job.campaignId}: could not queue its sources for Recall: ${String(error)}`);
        });
    },
    onGiveUp: async (job) => {
      if (!job.campaignId) return;
      for (const file of await deps.store.waiting(job.campaignId))
        await deps.store.finish(file.id, { status: 'failed' });
    },
  };
}
