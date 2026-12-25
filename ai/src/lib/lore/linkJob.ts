/**
 * Lore Import's link run (0.9.6): asks of each piece of each source which of the entries it names are connected, and
 * saves what passes the rules in `links.ts`. A piece is marked asked only once its links are written, so a restart or
 * a model that went away costs that piece and nothing else.
 */
import { chunkLines } from '../chunk.js';
import type { JobQueue } from '../jobs/queue.js';
import type { JobHandler } from '../jobs/worker.js';
import { askTwice, type Ask } from './ask.js';
import type { LinkStore } from './linkStore.js';
import { askedKey, buildLinkPrompt, judgeLinks, MAX_NAMES, namedIn, pairKey } from './links.js';
import { PIECE_CHARS } from './pieces.js';
import type { Job } from '../../types/index.js';

export const LORE_LINKS_JOB = 'lore-links';

export interface FindLinksDeps {
  store: LinkStore;
  /** Waits while a table records, when the operator asked for that. */
  gate?: (() => Promise<void>) | undefined;
  pieceChars?: number | undefined;
}

export interface LoreLinksDeps extends FindLinksDeps {
  /** The model for one job, from the operator's settings at the time it runs. */
  ask: (job: Job) => Promise<Ask>;
  log?: (message: string) => void;
}

/**
 * After a build: the link run as a job of its own, so it is retried and survives a restart, and the build's job ends
 * with the build (a new build would otherwise be taken for the one still running).
 */
export async function queueLinks(
  store: LinkStore,
  queue: JobQueue,
  campaignId: string,
  now: number,
): Promise<void> {
  // The job first: a run row with no job behind it reads as failed.
  await queue.enqueue({ kind: LORE_LINKS_JOB, campaignId, dedupeQueuedOnly: true }, now);
  await store.setRun(campaignId, { status: 'queued', done: 0, total: 0, added: 0 });
}

/** Looks for links in every source of the campaign. Returns how many it added. */
export async function findLinks(
  deps: FindLinksDeps,
  ask: () => Promise<Ask>,
  campaignId: string,
  progress: (done: number, total: number, added: number) => Promise<void> = async () => undefined,
): Promise<number> {
  const { store } = deps;
  const entries = await store.entries(campaignId);
  const work = [];
  for (const source of await store.sources(campaignId))
    for (const piece of chunkLines(source.text.split('\n'), deps.pieceChars ?? PIECE_CHARS)) {
      const named = namedIn(piece, entries).slice(0, MAX_NAMES);
      if (named.length < 2) continue;
      const key = askedKey(piece, named);
      if (!(await store.asked(source.id, key))) work.push({ source, piece, named, key });
    }
  await progress(0, work.length, 0);
  let model: Ask | undefined;
  let added = 0;
  for (const [index, { source, piece, named, key }] of work.entries()) {
    model ??= await ask();
    await deps.gate?.();
    const answer = await askTwice(model, buildLinkPrompt(piece, named));
    const taken = await store.taken(campaignId);
    for (const link of judgeLinks(answer, piece, named, taken, entries)) {
      if (taken.has(pairKey(link.fromId, link.toId))) continue;
      if (await store.addLink(campaignId, link)) added += 1;
    }
    await store.markAsked(source.id, key);
    await progress(index + 1, work.length, added);
  }
  return added;
}

export function createLoreLinksHandler(deps: LoreLinksDeps): JobHandler {
  const { store } = deps;
  return {
    run: async (job) => {
      const campaignId = job.campaignId;
      if (!campaignId) return;
      let now = { done: 0, total: 0, added: 0 };
      try {
        await findLinks(
          deps,
          () => deps.ask(job),
          campaignId,
          async (done, total, added) => {
            now = { done, total, added };
            await store.setRun(campaignId, { status: 'running', ...now });
          },
        );
        await store.setRun(campaignId, { status: 'done', ...now });
        deps.log?.(`${campaignId}: ${now.added} link(s) added from the sources`);
      } catch (error) {
        await store.setRun(campaignId, { status: 'failed', ...now });
        throw error;
      }
    },
    // A worker that died mid-run never reached the catch above.
    onGiveUp: async (job) => {
      if (job.campaignId)
        await store.setRun(job.campaignId, { status: 'failed', done: 0, total: 0, added: 0 });
    },
  };
}
