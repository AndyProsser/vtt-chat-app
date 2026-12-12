import { createHash, randomUUID } from 'node:crypto';

import type { LoreImport, LoreProposal, LoreStatus } from '@vtt-chat-app/shared';

import type { User } from '../../types/index.js';
import { DomainError } from '../errors.js';
import { detectMedia, type MediaStorage } from '../media/mediaStorage.js';
import type { RecallLive } from '../recall/liveIndex.js';
import type { Store } from '../store/store.js';
import type { GlossaryTerm, TableStore } from '../table/tableStore.js';
import type { LoreRecord, LoreStore } from './loreStore.js';

/**
 * Lore import (0.8.0 routes and storage, protocol 6 row 5). The DM gives the campaign's background as text or a narration
 * recording; the 0.8.3 pipeline proposes entries (applying the confident ones itself, key rule 1) and the DM ticks among
 * the unsure ones here. Imports are DM-only, and so is what they teach unless the DM says the table may know it.
 */
export interface LoreServiceDeps {
  store: Store;
  lore: LoreStore;
  table: TableStore;
  media: MediaStorage | undefined;
  /** The largest narration, in bytes (the operator's DM-attachment ceiling). */
  maxAudioBytes: number;
  liveIndex?: Pick<RecallLive, 'lore'>;
  /** Tells the DM's open apps that an import moved on (`lore.state`). */
  onState?: (campaignId: string, importId: string, status: LoreStatus) => void;
  now?: () => number;
  newId?: () => string;
}

const LORE_TEXT_MAX = 200_000;
/**
 * Narrations a campaign may have waiting to be transcribed: each is up to the DM-attachment ceiling, and the audio is
 * deleted once transcribed, so this bounds the disk a campaign's lore can hold (security review, 2026-12-05).
 */
const PENDING_NARRATIONS_MAX = 2;
const TITLE_MAX = 200;

export class LoreService {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: LoreServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  async list(user: User, campaignId: string): Promise<LoreImport[]> {
    await this.requireDm(user, campaignId);
    return (await this.deps.lore.list(campaignId)).map(view);
  }

  async createText(user: User, campaignId: string, input: { text: string; title?: string }) {
    await this.requireDm(user, campaignId);
    const text = input.text.replace(/\r\n?/g, '\n').trim();
    if (text === '') throw new DomainError('invalid_input', 'the lore is empty');
    if ([...text].length > LORE_TEXT_MAX)
      throw new DomainError('too_large', 'that is too much lore at once');
    return this.create(campaignId, { kind: 'text', title: input.title, text, mediaId: null });
  }

  /**
   * One narration upload at a time per campaign (this backend is one process per server), so two sent at once cannot
   * both pass the cap below (security review, 2026-12-05).
   */
  private readonly audioLocks = new Map<string, Promise<unknown>>();

  createAudio(user: User, campaignId: string, bytes: Buffer, title?: string) {
    const previous = this.audioLocks.get(campaignId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.createAudioNow(user, campaignId, bytes, title));
    this.audioLocks.set(campaignId, next);
    void next
      .catch(() => undefined)
      .then(() => {
        if (this.audioLocks.get(campaignId) === next) this.audioLocks.delete(campaignId);
      });
    return next;
  }

  private async createAudioNow(user: User, campaignId: string, bytes: Buffer, title?: string) {
    await this.requireDm(user, campaignId);
    if (!this.deps.media) throw new DomainError('unsupported_media', 'this server keeps no files');
    if (bytes.length > this.deps.maxAudioBytes)
      throw new DomainError('too_large', 'that recording is too long');
    const waiting = (await this.deps.lore.list(campaignId)).filter(
      // Every narration still holding its audio counts, whatever its state: freeing a slot is freeing the disk.
      (r) => r.kind === 'audio' && r.mediaId !== null,
    );
    if (waiting.length >= PENDING_NARRATIONS_MAX)
      throw new DomainError(
        'conflict',
        'wait for the narrations already sent to be transcribed, or delete one, before sending another',
      );
    const detected = detectMedia(bytes);
    if (detected?.kind !== 'audio')
      throw new DomainError('unsupported_media', 'that is not a recording');
    const mediaId = this.newId();
    await this.deps.media.put(mediaId, bytes);
    await this.deps.table.putMedia({
      id: mediaId,
      ownerId: user.id,
      kind: 'audio',
      mime: detected.mime,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      originalName: (title ?? 'narration').slice(0, TITLE_MAX),
      createdAt: this.now(),
    });
    return this.create(campaignId, { kind: 'audio', title, text: null, mediaId });
  }

  async proposals(user: User, campaignId: string, id: string): Promise<LoreProposal[]> {
    await this.requireDm(user, campaignId);
    const r = await this.own(campaignId, id);
    if (r.status !== 'ready') throw new DomainError('conflict', 'nothing to look at yet');
    return r.proposals ?? [];
  }

  /** Saves the proposals the DM kept. Nothing was saved before this (for the unsure ones the DM decides). */
  async apply(user: User, campaignId: string, id: string, keep: string[], tableKnows: string[]) {
    await this.requireDm(user, campaignId);
    const r = await this.own(campaignId, id);
    // One conditional update first: a second apply (two tabs, a double click) does nothing.
    if (!(await this.deps.lore.markApplied(id, this.now())))
      throw new DomainError('conflict', 'this lore is not waiting to be applied');
    const kept = (r.proposals ?? []).filter((p) => keep.includes(p.tempId));
    const source = r.kind === 'audio' ? 'import-audio' : 'import-text';
    for (const p of kept) await this.keep(campaignId, p, source, tableKnows.includes(p.tempId));
    await this.relate(campaignId, kept);
    if (r.text) void this.deps.liveIndex?.lore(campaignId, id, r.text, r.title);
    // The narration's audio goes once it has been read (Andy, 2026-11-24): applied means transcribed.
    if (r.mediaId) await this.dropAudio({ ...r, status: 'applied', appliedAt: this.now() });
    this.deps.onState?.(campaignId, id, 'applied');
  }

  async remove(user: User, campaignId: string, id: string): Promise<void> {
    await this.requireDm(user, campaignId);
    await this.own(campaignId, id);
    const gone = await this.deps.lore.deleteUnapplied(id);
    if (!gone)
      throw new DomainError('conflict', 'applied lore stays; delete its entries from the glossary');
    if (gone.mediaId) {
      await this.deps.media?.delete(gone.mediaId).catch(() => undefined);
      await this.deps.table.deleteMedia(gone.mediaId).catch(() => undefined);
    }
  }

  private async dropAudio(r: LoreRecord): Promise<void> {
    const mediaId = r.mediaId!;
    await this.deps.lore.put({ ...r, mediaId: null });
    await this.deps.media?.delete(mediaId).catch(() => undefined);
    await this.deps.table.deleteMedia(mediaId).catch(() => undefined);
  }

  private async create(
    campaignId: string,
    input: {
      kind: 'text' | 'audio';
      title: string | undefined;
      text: string | null;
      mediaId: string | null;
    },
  ) {
    const title =
      (input.title ?? '').trim().slice(0, TITLE_MAX) ||
      (input.kind === 'audio' ? 'Narration' : 'Lore');
    const record: LoreRecord = {
      id: this.newId(),
      campaignId,
      title,
      kind: input.kind,
      status: 'queued',
      text: input.text,
      mediaId: input.mediaId,
      proposals: null,
      error: null,
      createdAt: this.now(),
      appliedAt: null,
    };
    await this.deps.lore.put(record);
    this.deps.onState?.(campaignId, record.id, 'queued');
    return { importId: record.id };
  }

  /** A kept proposal becomes the DM's own entry (their background: the AI never rewrites it later). */
  private async keep(
    campaignId: string,
    p: LoreProposal,
    source: 'import-text' | 'import-audio',
    table: boolean,
  ) {
    const terms = await this.deps.table.listGlossary(campaignId);
    const existing =
      (p.action === 'merge' && terms.find((t) => t.id === p.mergeIntoId)) ||
      terms.find((t) => t.term.toLowerCase() === p.name.toLowerCase());
    if (existing) {
      // Known already: it learns the new names, never new words over the DM's.
      const aliases = [...new Set([...existing.aliases, ...p.aliases, p.name])].filter(
        (a) => a.toLowerCase() !== existing.term.toLowerCase(),
      );
      await this.deps.table.putGlossaryTerm({ ...existing, aliases });
      return;
    }
    const term: GlossaryTerm = {
      id: this.newId(),
      campaignId,
      term: p.name.trim().slice(0, 100),
      kind: p.kind,
      aliases: p.aliases,
      status: 'approved',
      createdAt: this.now(),
      gist: p.gist.slice(0, 400),
      source,
      visibility: table ? 'table' : 'dm',
      dmOwned: true,
    };
    await this.deps.table.putGlossaryTerm(term);
  }

  private async relate(campaignId: string, kept: LoreProposal[]): Promise<void> {
    const byName = new Map(
      (await this.deps.table.listGlossary(campaignId)).map((t) => [t.term.toLowerCase(), t.id]),
    );
    for (const p of kept)
      for (const rel of p.relations) {
        const from = byName.get(p.name.toLowerCase());
        const to = byName.get(rel.otherName.toLowerCase());
        if (!from || !to || from === to) continue;
        await this.deps.table.putGlossaryRelation({
          id: this.newId(),
          campaignId,
          fromId: from,
          toId: to,
          fact: rel.fact.slice(0, 400),
          firstRecordingId: null,
          lastRecordingId: null,
        });
      }
  }

  private async own(campaignId: string, id: string): Promise<LoreRecord> {
    const r = await this.deps.lore.get(id);
    if (!r || r.campaignId !== campaignId) throw new DomainError('not_found');
    return r;
  }

  /** Throws unless `user` is this campaign's DM. Public so an upload route can ask before it reads the body. */
  async requireDm(user: User, campaignId: string): Promise<void> {
    const m = await this.deps.store.getMembership(campaignId, user.id);
    if (!m || m.role !== 'dm') throw new DomainError('forbidden', 'lore is the DM’s');
  }
}

const view = (r: LoreRecord): LoreImport => ({
  id: r.id,
  title: r.title,
  kind: r.kind,
  status: r.status,
  createdAt: r.createdAt,
  appliedAt: r.appliedAt,
});
