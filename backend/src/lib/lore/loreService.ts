import { createHash, randomUUID } from 'node:crypto';

import {
  LORE_MP4_BRANDS,
  LORE_PASTE_MAX,
  type LoreArchive,
  type LoreArchivedSource,
  type LoreBuild,
  type LoreLinkRun,
  type LoreBuildEntry,
  type LoreOverview,
  type LoreSource,
} from '@vtt-chat-app/shared';

import { MAX_CAMPAIGN_HANDOUT_BYTES } from '../../consts/index.js';
import type { User } from '../../types/index.js';
import { DomainError } from '../errors.js';
import { detectMedia, type DetectedMedia, type MediaStorage } from '../media/mediaStorage.js';
import type { Store } from '../store/store.js';
import type { GmNoteFileView, GmNotesService } from '../table/gmNotesService.js';
import type { MediaFile, TableStore } from '../table/tableStore.js';
import type { LoreSourceRecord, LoreStore } from './loreStore.js';

export interface LoreServiceDeps {
  /** Recall hears about a source's words as they change. Never throws; absent when Recall is not wired. */
  recall?: { lore(campaignId: string, id: string, text: string, title?: string): Promise<void> };
  store: Store;
  table: TableStore;
  lore: LoreStore;
  media: MediaStorage | undefined;
  /** The largest single file, in bytes (the operator's `GM_NOTES_MAX_MB`). */
  maxFileBytes: number;
  /**
   * Queues work for the worker on a campaign: a build, or reading uploaded files. Absent on a server with no database,
   * where nothing could run it.
   */
  enqueue?: (campaignId: string, job: LoreJob) => Promise<void>;
  /**
   * Whether a link run's job is still waiting or running. A run can wait hours behind a recording, so its age says
   * nothing; a job cancelled or abandoned leaves a run that nothing will ever finish.
   */
  linkJobPending?: (campaignId: string) => Promise<boolean>;
  /** Days an archived source is kept (`LORE_ARCHIVE_DAYS`, default 30); 0 keeps it until the DM deletes it. */
  archiveDays?: number;
  /** Where Move to Notes puts a picture or a PDF. */
  notes?: Pick<GmNotesService, 'addFile'>;
  now?: () => number;
  newId?: () => string;
}

export type LoreJob = 'build' | 'read' | 'links';

/** How long an archived source is kept unless the operator says otherwise. */
const ARCHIVE_DAYS = 30;
const DAY_MS = 86_400_000;

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const EXTENSIONS: Record<string, LoreSource['kind']> = {
  docx: 'docx',
  pdf: 'pdf',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  m4a: 'audio',
  mp3: 'audio',
  wav: 'audio',
  ogg: 'audio',
  flac: 'audio',
  webm: 'audio',
  mp4: 'audio',
};

/** How many narrations a campaign may have waiting with their audio still stored. */
const MAX_NARRATIONS_HOLDING_AUDIO = 10;

/**
 * What a phone or a browser records, beyond what `detectMedia` accepts. Here and not there: handouts and the soundboard
 * have no use for these, and a narration is only ever read by the worker.
 */
function detectRecording(bytes: Buffer): DetectedMedia | undefined {
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    return { kind: 'audio', mime: 'audio/webm' };
  if (
    bytes.subarray(4, 8).toString('latin1') === 'ftyp' &&
    LORE_MP4_BRANDS.includes(bytes.subarray(8, 12).toString('latin1'))
  )
    return { kind: 'audio', mime: 'audio/mp4' };
  return undefined;
}

/** What a file's first bytes say it is, when that agrees with its extension. */
function detectSource(
  kind: LoreSource['kind'],
  bytes: Buffer,
):
  | Omit<MediaFile, 'id' | 'ownerId' | 'bytes' | 'sha256' | 'originalName' | 'createdAt'>
  | undefined {
  if (kind === 'docx')
    return bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
      ? { kind: 'document', mime: DOCX_MIME }
      : undefined;
  const found: DetectedMedia | undefined =
    detectMedia(bytes) ?? (kind === 'audio' ? detectRecording(bytes) : undefined);
  if (found?.kind !== kind) return undefined;
  // A narration is stored as a `document`: it is for the worker to read once, and must not count as one of the
  // DM's soundboard clips.
  return found.kind === 'audio' ? { kind: 'document', mime: found.mime } : found;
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

  /**
   * Deletes the audio of narrations that have been transcribed. Done here and not by the worker, whose view of the
   * media directory is read-only; asked for whenever the DM looks, which the app does as soon as a reading ends.
   */
  async releaseAudio(campaignId: string): Promise<void> {
    const { lore, media, table } = this.deps;
    for (const s of await lore.listSources(campaignId)) {
      if (s.kind !== 'audio' || !s.mediaId || (s.status !== 'ready' && s.status !== 'no-text'))
        continue;
      await media?.delete(s.mediaId);
      await table.deleteMedia(s.mediaId);
      await lore.clearMedia(s.id);
    }
  }

  /** Puts a source whose reading failed back in the queue. */
  async readAgain(user: User, campaignId: string, id: string): Promise<LoreSource> {
    await this.requireDm(user, campaignId);
    return this.locked(campaignId, async () => {
      const record = await this.own(campaignId, id);
      const { enqueue, lore } = this.deps;
      if (record.status !== 'failed' || !record.mediaId || !enqueue)
        throw new DomainError('conflict', 'there is nothing to read again');
      const next: LoreSourceRecord = { ...record, status: 'reading', updatedAt: this.now() };
      await lore.putSource(next);
      try {
        await enqueue(campaignId, 'read');
      } catch (error) {
        await lore.putSource(record);
        throw error;
      }
      return view(next);
    });
  }

  async overview(user: User, campaignId: string): Promise<LoreOverview> {
    await this.requireDm(user, campaignId);
    await this.releaseAudio(campaignId);
    await this.locked(campaignId, () => this.archiveSettled(campaignId));
    const [sources, build, waiting] = await Promise.all([
      this.deps.lore.listSources(campaignId),
      this.deps.lore.latestBuild(campaignId),
      this.deps.lore.listItems(campaignId, 'waiting'),
    ]);
    return {
      sources: sources.filter((s) => s.archivedAt === null).map(view),
      build,
      waiting: waiting.length,
    };
  }

  /**
   * Archives every source that a finished build has read as it is now and that no waiting suggestion came from. The
   * archive only hides: the words stay, and Recall keeps them. Call it inside `locked`.
   */
  private async archiveSettled(campaignId: string): Promise<void> {
    const { lore } = this.deps;
    const build = await lore.latestBuild(campaignId);
    if (build?.status === 'queued' || build?.status === 'running') return;
    const [sources, waiting] = await Promise.all([
      lore.listSources(campaignId),
      lore.listItems(campaignId, 'waiting'),
    ]);
    const held = new Set(waiting.flatMap((i) => i.sourceIds));
    for (const s of sources)
      if (s.archivedAt === null && view(s).built && buildable(s) && !held.has(s.id))
        await lore.putSource({ ...s, archivedAt: this.now() });
  }

  async archived(user: User, campaignId: string): Promise<LoreArchivedSource[]> {
    await this.requireDm(user, campaignId);
    const days = this.deps.archiveDays ?? ARCHIVE_DAYS;
    return (await this.deps.lore.listSources(campaignId)).flatMap((s) =>
      s.archivedAt === null
        ? []
        : [
            {
              id: s.id,
              title: s.title,
              kind: s.kind,
              archivedAt: s.archivedAt,
              deletesAt: days > 0 ? s.archivedAt + days * DAY_MS : null,
            },
          ],
    );
  }

  /**
   * The archive tray: every build the campaign still lists (newest first) with what it read and how much of what it
   * suggested is still waiting, and the archived sources no build lists.
   */
  async archive(user: User, campaignId: string): Promise<LoreArchive> {
    await this.requireDm(user, campaignId);
    const { lore } = this.deps;
    const days = this.deps.archiveDays ?? ARCHIVE_DAYS;
    const [builds, sources, waiting, archived] = await Promise.all([
      lore.listBuilds(campaignId),
      lore.listSources(campaignId),
      lore.listItems(campaignId, 'waiting'),
      this.archived(user, campaignId),
    ]);
    const byId = new Map(sources.map((s) => [s.id, s]));
    const listed = new Set(builds.flatMap((b) => b.sourceIds));
    const entries: LoreBuildEntry[] = [];
    for (const b of builds) {
      const own = b.sourceIds.flatMap((id) => {
        const s = byId.get(id);
        return s
          ? [
              {
                id: s.id,
                title: s.title,
                kind: s.kind,
                archivedAt: s.archivedAt,
                deletesAt: s.archivedAt !== null && days > 0 ? s.archivedAt + days * DAY_MS : null,
              },
            ]
          : [];
      });
      const left = waiting.filter((i) => i.buildId === b.id).length;
      // A finished build whose files are all gone and that has nothing left to review has nothing to show.
      if (b.status === 'done' && own.length === 0 && left === 0) continue;
      entries.push({
        id: b.id,
        status: b.status,
        done: b.done,
        total: b.total,
        createdAt: b.createdAt,
        waiting: left,
        sources: own,
      });
    }
    return { builds: entries, sources: archived.filter((s) => !listed.has(s.id)) };
  }

  /**
   * Cancels a running build or deletes a finished one. Its suggestions that are still waiting go with it (answered
   * ones were applied and stay); the sources it read go back to the Build screen, to be built again, unless a later
   * build also read them.
   */
  async deleteBuild(user: User, campaignId: string, buildId: string): Promise<void> {
    await this.requireDm(user, campaignId);
    const { lore } = this.deps;
    await this.locked(campaignId, async () => {
      const build = await lore.getBuild(buildId);
      if (build?.campaignId !== campaignId) throw new DomainError('not_found');
      await lore.deleteBuild(buildId);
      const others = new Set((await lore.listBuilds(campaignId)).flatMap((b) => b.sourceIds));
      for (const id of build.sourceIds) {
        const s = await lore.getSource(id);
        if (s?.campaignId === campaignId && !others.has(id))
          await lore.putSource({ ...s, archivedAt: null, builtHash: null, updatedAt: this.now() });
      }
    });
  }

  /**
   * Back to the Build screen, to be built again: it is marked as not read yet, because a source that is built and has
   * nothing waiting is exactly what gets archived.
   */
  async restore(user: User, campaignId: string, id: string): Promise<LoreSource> {
    await this.requireDm(user, campaignId);
    return this.locked(campaignId, async () => {
      const record = await this.own(campaignId, id);
      const next = { ...record, archivedAt: null, builtHash: null, updatedAt: this.now() };
      await this.deps.lore.putSource(next);
      return view(next);
    });
  }

  /**
   * Daily: archives what has settled (so a DM who never opens the page still has it tidied), then deletes what has
   * been archived longer than the operator allows. Returns how many sources it deleted.
   */
  async sweep(): Promise<number> {
    const { lore } = this.deps;
    const days = this.deps.archiveDays ?? ARCHIVE_DAYS;
    let deleted = 0;
    for (const campaignId of await lore.campaignIdsWithSources()) {
      await this.locked(campaignId, () => this.archiveSettled(campaignId));
      if (days > 0) {
        const cutoff = this.now() - days * DAY_MS;
        for (const s of await lore.listSources(campaignId))
          if (s.archivedAt !== null && s.archivedAt <= cutoff) {
            await this.discard(campaignId, s.id);
            deleted += 1;
          }
      }
      await this.locked(campaignId, () => this.dropEmptyBuilds(campaignId));
    }
    return deleted;
  }

  /** A finished build whose files are all gone and that has nothing left to review is only clutter in the list. */
  private async dropEmptyBuilds(campaignId: string): Promise<void> {
    const { lore } = this.deps;
    const [builds, sources, waiting] = await Promise.all([
      lore.listBuilds(campaignId),
      lore.listSources(campaignId),
      lore.listItems(campaignId, 'waiting'),
    ]);
    const have = new Set(sources.map((s) => s.id));
    for (const b of builds)
      if (
        b.status === 'done' &&
        !b.sourceIds.some((id) => have.has(id)) &&
        !waiting.some((i) => i.buildId === b.id)
      )
        await lore.deleteBuild(b.id);
  }

  /** A picture or a PDF leaves Lore Import for the DM's Notes: moved, so it is not stored twice. */
  async moveToNotes(user: User, campaignId: string, id: string): Promise<GmNoteFileView> {
    await this.requireDm(user, campaignId);
    const { notes, media } = this.deps;
    const record = await this.own(campaignId, id);
    if ((record.kind !== 'image' && record.kind !== 'pdf') || !record.mediaId)
      throw new DomainError('conflict', 'only a picture or a PDF can be moved to Notes');
    const bytes = await media?.get(record.mediaId);
    if (!notes || !bytes) throw new DomainError('conflict', 'that file is no longer kept');
    const file = await notes.addFile(user, campaignId, { bytes, name: record.title });
    await this.discard(campaignId, id);
    return file;
  }

  async startBuild(user: User, campaignId: string): Promise<LoreBuild> {
    await this.requireDm(user, campaignId);
    const { enqueue, lore } = this.deps;
    if (!enqueue) throw new DomainError('conflict', 'this server cannot run a transmutation');
    return this.locked(campaignId, async () => {
      const latest = await lore.latestBuild(campaignId);
      if (latest?.status === 'queued' || latest?.status === 'running')
        throw new DomainError('conflict', 'a transmutation is already running');
      const [sources, waiting] = await Promise.all([
        lore.listSources(campaignId),
        lore.listItems(campaignId, 'waiting'),
      ]);
      const behind = new Set(waiting.flatMap((i) => i.sourceIds));
      if (!sources.some((s) => buildable(s) && (!view(s).built || behind.has(s.id))))
        throw new DomainError('conflict', 'there is nothing new to transmute from');
      const build: LoreBuild = { id: this.newId(), status: 'queued', done: 0, total: 0 };
      await lore.putBuild(campaignId, build, this.now());
      try {
        await enqueue(campaignId, 'build');
      } catch (error) {
        await lore.putBuild(campaignId, { ...build, status: 'failed' });
        throw error;
      }
      return build;
    });
  }

  /** "Find links" (0.9.6): a pass over the sources for how the approved entries are connected. */
  async startLinks(user: User, campaignId: string): Promise<LoreLinkRun> {
    await this.requireDm(user, campaignId);
    const { enqueue, lore } = this.deps;
    if (!enqueue) throw new DomainError('conflict', 'this server cannot look for links');
    return this.locked(campaignId, async () => {
      const [build, run] = await Promise.all([
        lore.latestBuild(campaignId),
        this.currentLinkRun(campaignId),
      ]);
      if (build?.status === 'queued' || build?.status === 'running')
        throw new DomainError('conflict', 'a transmutation is running: it looks for links itself');
      if (run?.status === 'queued' || run?.status === 'running')
        throw new DomainError('conflict', 'already looking for links');
      const fresh: LoreLinkRun = { status: 'queued', done: 0, total: 0, added: 0 };
      await lore.putLinkRun(campaignId, fresh, this.now());
      try {
        await enqueue(campaignId, 'links');
      } catch (error) {
        await lore.putLinkRun(campaignId, { ...fresh, status: 'failed' }, this.now());
        throw error;
      }
      return fresh;
    });
  }

  async linkRun(user: User, campaignId: string): Promise<LoreLinkRun | null> {
    await this.requireDm(user, campaignId);
    // Locked, so a run being started is not read between its row and its job.
    return this.locked(campaignId, () => this.currentLinkRun(campaignId));
  }

  private async currentLinkRun(campaignId: string): Promise<LoreLinkRun | null> {
    const { lore, linkJobPending } = this.deps;
    const read = async (): Promise<LoreLinkRun | null> => {
      const run = await lore.getLinkRun(campaignId);
      if (!run) return null;
      const { status, done, total, added } = run;
      return { status, done, total, added };
    };
    const run = await read();
    if (run?.status !== 'queued' && run?.status !== 'running') return run;
    if (!linkJobPending || (await linkJobPending(campaignId))) return run;
    // Read again: the job may have finished between the two looks.
    const after = await read();
    return after?.status === 'queued' || after?.status === 'running'
      ? { ...after, status: 'failed' }
      : after;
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
    const extension = dot === -1 ? '' : input.name.slice(dot + 1).toLowerCase();
    const binary = EXTENSIONS[extension];
    if (binary) return this.locked(campaignId, () => this.store(user, campaignId, binary, input));
    const kind = TEXT_KINDS[extension];
    if (!kind)
      throw new DomainError(
        'unsupported_media',
        'sources are text, Markdown, Word (.docx), PDFs, pictures and audio',
      );
    let decoded: string;
    try {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(input.bytes);
    } catch {
      throw new DomainError('unsupported_media', 'that file is not text this server can read');
    }
    return this.insert(campaignId, kind, input.name.slice(0, dot), cleanText(decoded));
  }

  /** A file the worker reads: kept as media, listed as `reading` until it has been looked at. */
  private async store(
    user: User,
    campaignId: string,
    kind: LoreSource['kind'],
    input: { bytes: Buffer; name: string },
  ): Promise<LoreSource> {
    const { media, table, lore, enqueue } = this.deps;
    if (!media || !enqueue)
      throw new DomainError('conflict', 'this server cannot keep files for Lore Import');
    const detected = detectSource(kind, input.bytes);
    if (!detected)
      throw new DomainError('unsupported_media', 'that file is not what its name says it is');
    await this.releaseAudio(campaignId);
    const sources = await lore.listSources(campaignId);
    if (sources.length >= MAX_SOURCES)
      throw new DomainError('too_large', `a campaign holds at most ${MAX_SOURCES} sources`);
    if (
      kind === 'audio' &&
      sources.filter((s) => s.kind === 'audio' && s.mediaId !== null).length >=
        MAX_NARRATIONS_HOLDING_AUDIO
    )
      throw new DomainError(
        'conflict',
        `${MAX_NARRATIONS_HOLDING_AUDIO} recordings are already waiting to be transcribed: let them finish, or delete one`,
      );
    await this.requireRoom(campaignId, input.bytes.length);
    const at = this.now();
    const file: MediaFile = {
      ...detected,
      id: this.newId(),
      ownerId: user.id,
      bytes: input.bytes.length,
      sha256: sha256(input.bytes),
      originalName: input.name.slice(0, 200),
      createdAt: at,
    };
    const record: LoreSourceRecord = {
      id: this.newId(),
      campaignId,
      title: cleanTitle(input.name.slice(0, input.name.lastIndexOf('.'))),
      kind,
      status: 'reading',
      text: null,
      mediaId: file.id,
      contentHash: file.sha256,
      builtHash: null,
      archivedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    await media.put(file.id, input.bytes);
    try {
      await table.putMedia(file);
      await lore.putSource(record);
    } catch (error) {
      await media.delete(file.id).catch(() => undefined);
      await table.deleteMedia(file.id).catch(() => undefined);
      throw error;
    }
    try {
      await enqueue(campaignId, 'read');
    } catch {
      const failed = { ...record, status: 'failed' as const };
      await lore.putSource(failed);
      return view(failed);
    }
    return view(record);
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
    // Changed words are not what a build read: back on the Build screen, whether or not it had been archived.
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
      next = { ...next, text, status: 'ready', contentHash: sha256(text), archivedAt: null };
    }
    await this.deps.lore.putSource(next);
    if (next.status === 'ready' && next.text !== null)
      void this.deps.recall?.lore(campaignId, id, next.text, next.title);
    return view(next);
  }

  async remove(user: User, campaignId: string, id: string): Promise<void> {
    await this.requireDm(user, campaignId);
    await this.own(campaignId, id);
    await this.discard(campaignId, id);
  }

  /** Deletes a source, its file, what Recall knows of it, and any waiting suggestion nothing else backs. */
  private async discard(campaignId: string, id: string): Promise<void> {
    const gone = await this.locked(campaignId, async () => {
      const deleted = await this.deps.lore.deleteSource(id);
      await this.deps.lore.dropOrphanItems(campaignId);
      return deleted;
    });
    void this.deps.recall?.lore(campaignId, id, '', '');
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
      archivedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    await this.deps.lore.putSource(record);
    void this.deps.recall?.lore(campaignId, record.id, text, record.title);
    return view(record);
  }
}

/** Something a build reads: text, or a picture (which becomes a handout draft). */
const buildable = (s: LoreSourceRecord): boolean =>
  s.status === 'ready' || (s.kind === 'image' && s.status === 'no-text');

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
