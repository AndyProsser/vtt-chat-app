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

export type CommitResult = 'written' | 'changed' | 'cancelled';

/** What the campaign already has that a suggestion could repeat: its handouts (a picture has no body) and the loot still on the shelf. */
export interface HeldContent {
  handouts: { title: string; body: string | null }[];
  loot: string[];
}

export interface LoreBuildStore {
  /** Ready sources that are new or changed since a build read them, or that a waiting suggestion came from. */
  sourcesToRead(campaignId: string): Promise<SourceToRead[]>;
  notes(campaignId: string): Promise<string>;
  known(campaignId: string): Promise<KnownEntry[]>;
  /** The campaign's handouts, and the loot still on its shelf: none of them is suggested again. */
  held(campaignId: string): Promise<HeldContent>;
  getChunk(sourceId: string, contentHash: string, index: number): Promise<unknown>;
  putChunk(sourceId: string, contentHash: string, index: number, result: unknown): Promise<void>;
  /** The campaign's build that is queued or running, or null: the DM may have cancelled it before the job began. */
  activeBuild(campaignId: string): Promise<string | null>;
  /**
   * Updates a build that is still queued or running. False when it is not (the DM cancelled or deleted it): the
   * caller stops, and writes nothing.
   */
  setBuild(
    buildId: string,
    state: { status: 'running' | 'failed' | 'done'; done?: number; total?: number },
  ): Promise<boolean>;
  /**
   * Writes a build's result in one transaction, only if the build is still active and every source is still there as
   * it was read. If a source was edited or deleted meanwhile nothing is written and this answers `changed`: the caller
   * works it out again without that source. `cancelled` means the build is gone. On `written` the sources' waiting
   * suggestions are replaced (the new ones belong to the build, which also records which sources it read) and the
   * sources are marked as read.
   */
  commit(
    campaignId: string,
    buildId: string,
    read: readonly { id: string; contentHash: string }[],
    result: BuildResult,
  ): Promise<CommitResult>;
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
  readonly heldHandouts: HeldContent['handouts'] = [];
  readonly heldLoot: string[] = [];
  readonly entries: FoundEntry[] = [];
  items: (NewItem & { state: 'waiting' | 'accepted' | 'skipped'; buildId?: string })[] = [];
  /** The sources the build read, as the commit recorded them. */
  buildSources: string[] = [];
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
  async held(): Promise<HeldContent> {
    return { handouts: this.heldHandouts, loot: this.heldLoot };
  }
  async getChunk(sourceId: string, hash: string, index: number): Promise<unknown> {
    return this.chunks.get(`${sourceId}|${hash}|${index}`);
  }
  async putChunk(sourceId: string, hash: string, index: number, result: unknown): Promise<void> {
    this.chunks.set(`${sourceId}|${hash}|${index}`, result);
  }
  /** Null once the DM cancels (a test sets it so). */
  async activeBuild(): Promise<string | null> {
    return this.build && ['queued', 'running'].includes(this.build.status) ? 'b1' : null;
  }
  async setBuild(
    _buildId: string,
    state: { status: string; done?: number; total?: number },
  ): Promise<boolean> {
    if (!this.build || !['queued', 'running'].includes(this.build.status)) return false;
    this.build = { ...this.build, ...state };
    return true;
  }
  async commit(
    _campaignId: string,
    _buildId: string,
    read: readonly { id: string; contentHash: string }[],
    result: BuildResult,
  ): Promise<CommitResult> {
    if (!this.build || !['queued', 'running'].includes(this.build.status)) return 'cancelled';
    if (read.some((r) => this.sources.get(r.id)?.contentHash !== r.contentHash)) return 'changed';
    const ids = new Set(read.map((r) => r.id));
    this.items = this.items.filter(
      (i) => i.state !== 'waiting' || !i.sourceIds.some((id) => ids.has(id)),
    );
    for (const item of result.items)
      if (!this.items.some((i) => i.fingerprint === item.fingerprint))
        this.items.push({ ...item, state: 'waiting', buildId: 'b1' });
    for (const e of result.entries)
      if (!this.entries.some((x) => x.name.toLowerCase() === e.name.toLowerCase()))
        this.entries.push(e);
    for (const r of read) this.sources.get(r.id)!.builtHash = r.contentHash;
    this.buildSources = read.map((r) => r.id);
    return 'written';
  }
}
