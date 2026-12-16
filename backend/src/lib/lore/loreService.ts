import { createHash, randomUUID } from 'node:crypto';

import {
  LORE_PASTE_MAX,
  type LoreBuild,
  type LoreOverview,
  type LoreSource,
} from '@vtt-chat-app/shared';

import { MAX_CAMPAIGN_HANDOUT_BYTES } from '../../consts/index.js';
import type { User } from '../../types/index.js';
import { DomainError } from '../errors.js';
import type { MediaStorage } from '../media/mediaStorage.js';
import type { Store } from '../store/store.js';
import type { TableStore } from '../table/tableStore.js';
import type { LoreSourceRecord, LoreStore } from './loreStore.js';

export interface LoreServiceDeps {
  store: Store;
  table: TableStore;
  lore: LoreStore;
  media: MediaStorage | undefined;
  /** The largest single file, in bytes (the operator's `GM_NOTES_MAX_MB`). */
  maxFileBytes: number;
  /** Queues the worker's build of a campaign. Absent on a server with no database, where nothing could run it. */
  enqueue?: (campaignId: string) => Promise<void>;
  now?: () => number;
  newId?: () => string;
}

export const sha256 = (value: string | Buffer): string =>
  createHash('sha256').update(value).digest('hex');

/** The most sources one campaign holds. Far more than a DM's notes, and a bound on what a build has to look at. */
const MAX_SOURCES = 500;

const TEXT_KINDS: Record<string, 'text' | 'markdown'> = {
  txt: 'text',
  md: 'markdown',
  markdown: 'markdown',
};

/** Lore Import's sources. **All of it is the DM's alone**: every method refuses anyone else. */
export class LoreService {
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: LoreServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  /** Throws unless `user` is this campaign's DM. Public so a route can ask before it reads a body. */
  async requireDm(user: User, campaignId: string): Promise<void> {
    const m = await this.deps.store.getMembership(campaignId, user.id);
    if (!m) throw new DomainError('forbidden', 'not a member of this campaign');
    if (m.role !== 'dm') throw new DomainError('forbidden', 'only the DM can read this');
  }

  async overview(user: User, campaignId: string): Promise<LoreOverview> {
    await this.requireDm(user, campaignId);
    const [sources, build, waiting] = await Promise.all([
      this.deps.lore.listSources(campaignId),
      this.deps.lore.latestBuild(campaignId),
      this.deps.lore.listItems(campaignId, 'waiting'),
    ]);
    return { sources: sources.map(view), build, waiting: waiting.length };
  }

  async startBuild(user: User, campaignId: string): Promise<LoreBuild> {
    await this.requireDm(user, campaignId);
    const { enqueue, lore } = this.deps;
    if (!enqueue) throw new DomainError('conflict', 'this server cannot run a build');
    return this.locked(campaignId, async () => {
      const latest = await lore.latestBuild(campaignId);
      if (latest?.status === 'queued' || latest?.status === 'running')
        throw new DomainError('conflict', 'a build is already running');
      const [sources, waiting] = await Promise.all([
        lore.listSources(campaignId),
        lore.listItems(campaignId, 'waiting'),
      ]);
      const behind = new Set(waiting.flatMap((i) => i.sourceIds));
      if (!sources.some((s) => s.status === 'ready' && (!view(s).built || behind.has(s.id))))
        throw new DomainError('conflict', 'there is nothing new to build from');
      const build: LoreBuild = { id: this.newId(), status: 'queued', done: 0, total: 0 };
      await lore.putBuild(campaignId, build);
      try {
        await enqueue(campaignId);
      } catch (error) {
        await lore.putBuild(campaignId, { ...build, status: 'failed' });
        throw error;
      }
      return build;
    });
  }

  async addPaste(
    user: User,
    campaignId: string,
    input: { title?: string | undefined; text: string },
  ): Promise<LoreSource> {
    await this.requireDm(user, campaignId);
    const text = cleanText(input.text);
    if ([...text].length > LORE_PASTE_MAX)
      throw new DomainError('too_large', 'that is too much to paste in one go: add it as a file');
    return this.insert(campaignId, 'paste', input.title || firstLine(text), text);
  }

  async addFile(
    user: User,
    campaignId: string,
    input: { bytes: Buffer; name: string },
  ): Promise<LoreSource> {
    await this.requireDm(user, campaignId);
    if (input.bytes.length > this.deps.maxFileBytes)
      throw new DomainError('too_large', 'that file is larger than this server allows');
    const dot = input.name.lastIndexOf('.');
    const kind = TEXT_KINDS[input.name.slice(dot + 1).toLowerCase()];
    if (dot === -1 || !kind)
      throw new DomainError('unsupported_media', 'sources are text (.txt) and Markdown (.md)');
    let decoded: string;
    try {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(input.bytes);
    } catch {
      throw new DomainError('unsupported_media', 'that file is not text this server can read');
    }
    return this.insert(campaignId, kind, input.name.slice(0, dot), cleanText(decoded));
  }

  async read(
    user: User,
    campaignId: string,
    id: string,
  ): Promise<{ source: LoreSource; text: string | null }> {
    await this.requireDm(user, campaignId);
    const record = await this.own(campaignId, id);
    return { source: view(record), text: record.text };
  }

  async update(
    user: User,
    campaignId: string,
    id: string,
    input: { title?: string | undefined; text?: string | undefined },
  ): Promise<LoreSource> {
    await this.requireDm(user, campaignId);
    return this.locked(campaignId, () => this.change(campaignId, id, input));
  }

  private async change(
    campaignId: string,
    id: string,
    input: { title?: string | undefined; text?: string | undefined },
  ): Promise<LoreSource> {
    const current = await this.own(campaignId, id);
    let next: LoreSourceRecord = { ...current, updatedAt: this.now() };
    if (input.title !== undefined) next.title = cleanTitle(input.title);
    if (input.text !== undefined) {
      if (current.status === 'reading')
        throw new DomainError('conflict', 'that source is still being read');
      const text = cleanText(input.text);
      const grows = Buffer.byteLength(text) - Buffer.byteLength(current.text ?? '');
      if (grows > 0) await this.requireRoom(campaignId, grows);
      if ([...text].length > Math.max(LORE_PASTE_MAX, [...(current.text ?? '')].length))
        throw new DomainError('too_large', 'that is too long');
      next = { ...next, text, status: 'ready', contentHash: sha256(text) };
    }
    await this.deps.lore.putSource(next);
    return view(next);
  }

  async remove(user: User, campaignId: string, id: string): Promise<void> {
    await this.requireDm(user, campaignId);
    await this.own(campaignId, id);
    const gone = await this.deps.lore.deleteSource(id);
    if (gone?.mediaId) {
      await this.deps.media?.delete(gone.mediaId).catch(() => undefined);
      await this.deps.table.deleteMedia(gone.mediaId).catch(() => undefined);
    }
  }

  /** Text is kept in the database, so it counts against the same allowance as the campaign's files. */
  private async requireRoom(campaignId: string, bytes: number): Promise<void> {
    const [files, text] = await Promise.all([
      this.deps.table.campaignHandoutBytes(campaignId),
      this.deps.lore.textBytes(campaignId),
    ]);
    if (files + text + bytes > MAX_CAMPAIGN_HANDOUT_BYTES)
      throw new DomainError('too_large', 'this campaign has used up its file storage');
  }

  /** One write at a time per campaign (the backend is one process), so a check against a limit and the write hold together. */
  private async locked<T>(campaignId: string, work: () => Promise<T>): Promise<T> {
    const turn = (this.queues.get(campaignId) ?? Promise.resolve()).then(work, work);
    const settled = turn.catch(() => undefined);
    this.queues.set(campaignId, settled);
    try {
      return await turn;
    } finally {
      if (this.queues.get(campaignId) === settled) this.queues.delete(campaignId);
    }
  }

  private async own(campaignId: string, id: string): Promise<LoreSourceRecord> {
    const record = await this.deps.lore.getSource(id);
    // A source of another campaign is indistinguishable from a missing one.
    if (!record || record.campaignId !== campaignId) throw new DomainError('not_found');
    return record;
  }

  private insert(
    campaignId: string,
    kind: LoreSource['kind'],
    title: string,
    text: string,
  ): Promise<LoreSource> {
    return this.locked(campaignId, () => this.write(campaignId, kind, title, text));
  }

  private async write(
    campaignId: string,
    kind: LoreSource['kind'],
    title: string,
    text: string,
  ): Promise<LoreSource> {
    if ((await this.deps.lore.listSources(campaignId)).length >= MAX_SOURCES)
      throw new DomainError('too_large', `a campaign holds at most ${MAX_SOURCES} sources`);
    await this.requireRoom(campaignId, Buffer.byteLength(text));
    const at = this.now();
    const record: LoreSourceRecord = {
      id: this.newId(),
      campaignId,
      title: cleanTitle(title),
      kind,
      status: 'ready',
      text,
      mediaId: null,
      contentHash: sha256(text),
      builtHash: null,
      createdAt: at,
      updatedAt: at,
    };
    await this.deps.lore.putSource(record);
    return view(record);
  }
}

const view = (r: LoreSourceRecord): LoreSource => ({
  id: r.id,
  title: r.title,
  kind: r.kind,
  status: r.status,
  built: r.builtHash !== null && r.builtHash === r.contentHash,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

function cleanText(raw: string): string {
  // Postgres text cannot hold a NUL.
  const text = raw.replace(/\r\n?/g, '\n').replaceAll('\u0000', '');
  if (text.trim() === '') throw new DomainError('invalid_input', 'there is no text in that');
  return text;
}

function cleanTitle(raw: string): string {
  return [...raw.trim().replace(/\s+/g, ' ')].slice(0, 200).join('') || 'Untitled';
}

function firstLine(text: string): string {
  const line = text
    .trim()
    .split('\n')[0]!
    .replace(/^#+\s*/, '');
  return [...line].slice(0, 60).join('');
}
