/** What the build job reads and writes. The real one is Postgres (postgresStore.ts); the memory one backs the tests. */
import type { LoreItemBody } from '@vtt-chat-app/shared';

import type { FoundEntry } from './prompt.js';
import type { KnownEntry } from './sort.js';

export interface SourceToRead {
  id: string;
  title: string;
  /** Empty for a picture. */
  text: string;
  contentHash: string;
  picture?: boolean;
}

export interface NewItem {
  body: LoreItemBody;
  sourceIds: string[];
  fingerprint: string;
}

export interface BuildResult {
  entries: FoundEntry[];
  items: NewItem[];
}

export interface LoreBuildStore {
  /** Ready sources that are new or changed since a build read them, or that a waiting suggestion came from. */
  sourcesToRead(campaignId: string): Promise<SourceToRead[]>;
  notes(campaignId: string): Promise<string>;
  known(campaignId: string): Promise<KnownEntry[]>;
  getChunk(sourceId: string, contentHash: string, index: number): Promise<unknown>;
  putChunk(sourceId: string, contentHash: string, index: number, result: unknown): Promise<void>;
  /** Updates the campaign's latest build. */
  setBuild(
    campaignId: string,
    state: { status: 'running' | 'failed' | 'done'; done?: number; total?: number },
  ): Promise<void>;
  /**
   * Writes a build's result in one transaction, only if every source is still there as it was read. If any was edited
   * or deleted meanwhile nothing is written and this answers false: the caller works it out again without that source.
   * On success the sources' waiting suggestions are replaced and the sources are marked as read.
   */
  commit(
    campaignId: string,
    read: readonly { id: string; contentHash: string }[],
    result: BuildResult,
  ): Promise<boolean>;
}

export class MemoryLoreBuildStore implements LoreBuildStore {
  readonly sources = new Map<
    string,
    {
      id: string;
      title: string;
      text: string;
      picture?: boolean;
      contentHash: string;
      builtHash: string | null;
    }
  >();
  notesBody = '';
  readonly entries: FoundEntry[] = [];
  items: (NewItem & { state: 'waiting' | 'accepted' | 'skipped' })[] = [];
  readonly chunks = new Map<string, unknown>();
  build: { status: string; done: number; total: number } | null = null;

  async sourcesToRead(): Promise<SourceToRead[]> {
    const waiting = new Set(
      this.items.filter((i) => i.state === 'waiting').flatMap((i) => i.sourceIds),
    );
    return [...this.sources.values()]
      .filter((s) => s.contentHash !== s.builtHash || waiting.has(s.id))
      .map(({ id, title, text, picture, contentHash }) => ({
        id,
        title,
        text,
        contentHash,
        ...(picture ? { picture } : {}),
      }));
  }
  async notes(): Promise<string> {
    return this.notesBody;
  }
  async known(): Promise<KnownEntry[]> {
    return [];
  }
  async getChunk(sourceId: string, hash: string, index: number): Promise<unknown> {
    return this.chunks.get(`${sourceId}|${hash}|${index}`);
  }
  async putChunk(sourceId: string, hash: string, index: number, result: unknown): Promise<void> {
    this.chunks.set(`${sourceId}|${hash}|${index}`, result);
  }
  async setBuild(
    _campaignId: string,
    state: { status: string; done?: number; total?: number },
  ): Promise<void> {
    if (this.build) this.build = { ...this.build, ...state };
  }
  async commit(
    _campaignId: string,
    read: readonly { id: string; contentHash: string }[],
    result: BuildResult,
  ): Promise<boolean> {
    if (read.some((r) => this.sources.get(r.id)?.contentHash !== r.contentHash)) return false;
    const ids = new Set(read.map((r) => r.id));
    this.items = this.items.filter(
      (i) => i.state !== 'waiting' || !i.sourceIds.some((id) => ids.has(id)),
    );
    for (const item of result.items)
      if (!this.items.some((i) => i.fingerprint === item.fingerprint))
        this.items.push({ ...item, state: 'waiting' });
    for (const e of result.entries)
      if (!this.entries.some((x) => x.name.toLowerCase() === e.name.toLowerCase()))
        this.entries.push(e);
    for (const r of read) this.sources.get(r.id)!.builtHash = r.contentHash;
    return true;
  }
}
