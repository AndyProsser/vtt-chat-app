import { createHash, randomUUID } from 'node:crypto';

import type { GlossaryEntry } from '@vtt-chat-app/shared';
import {
  GLOSSARY_ALIASES_MAX,
  GLOSSARY_TERM_MAX,
  GLOSSARY_TERMS_MAX,
  GM_NOTES_BODY_MAX,
  isGlossaryKind,
  type GlossaryKind,
} from '@vtt-chat-app/shared';

import { MAX_CAMPAIGN_HANDOUT_BYTES } from '../../consts/index.js';
import type { User } from '../../types/index.js';
import { DomainError } from '../errors.js';
import {
  detectMedia,
  openMedia,
  type MediaBody,
  type MediaStorage,
} from '../media/mediaStorage.js';
import type { Store } from '../store/store.js';
import type { RecallLive } from '../recall/liveIndex.js';
import type { GlossaryTerm, GmNoteFile, MediaFile, TableStore } from './tableStore.js';

export interface GmNotesDeps {
  store: Store;
  table: TableStore;
  media: MediaStorage | undefined;
  /** The largest single attachment, in bytes (the operator's `GM_NOTES_MAX_MB`). */
  maxFileBytes: number;
  /** Recall's live writes (0.8.0); absent when Recall cannot run (no Postgres) or in tests that do not need it. */
  liveIndex?: RecallLive;
  /** Each session's 1-based number in its campaign, for "first seen in session 3" (0.8.0). Absent: no numbers. */
  recordingNumbers?: (campaignId: string) => Promise<Map<string, number>>;
  now?: () => number;
  newId?: () => string;
}

/** What the apps see of an attachment. */
export interface GmNoteFileView {
  id: string;
  /** The media file, which is how a Recall passage names a PDF. */
  mediaId: string;
  name: string;
  kind: 'image' | 'pdf';
  mime: string;
  bytes: number;
  createdAt: number;
}

/**
 * The DM's notes and the campaign glossary (Stage 11 items 5 and 6). **Both are the DM's alone**:
 * every method refuses anyone who is not the DM of that campaign, a player included. The notes are one Markdown page
 * per campaign with picture and PDF attachments (checked by their bytes, like handouts); the glossary is a list of
 * terms, with room for suggestions that wait for approval.
 */
export class GmNotesService {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: GmNotesDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  /** Throws unless `user` is this campaign's DM. Public so an upload route can ask before it reads the body. */
  async requireDm(user: User, campaignId: string): Promise<void> {
    const m = await this.deps.store.getMembership(campaignId, user.id);
    if (!m) throw new DomainError('forbidden', 'not a member of this campaign');
    if (m.role !== 'dm') throw new DomainError('forbidden', 'only the DM can read this');
  }

  // ── Notes ──────────────────────────────────────────────────────────────

  async get(user: User, campaignId: string) {
    await this.requireDm(user, campaignId);
    const [notes, files] = await Promise.all([
      this.deps.table.getGmNotes(campaignId),
      this.deps.table.listGmNoteFiles(campaignId),
    ]);
    const views: GmNoteFileView[] = [];
    for (const f of files) {
      const media = await this.deps.table.getMedia(f.mediaId);
      if (media && (media.kind === 'image' || media.kind === 'pdf'))
        views.push({
          id: f.id,
          mediaId: f.mediaId,
          name: f.name,
          kind: media.kind,
          mime: media.mime,
          bytes: media.bytes,
          createdAt: f.createdAt,
        });
    }
    return {
      body: notes?.body ?? '',
      updatedAt: notes?.updatedAt ?? null,
      files: views,
      /** The largest attachment this server takes, so the app can say so before uploading. */
      maxFileBytes: this.deps.maxFileBytes,
    };
  }

  /**
   * `base` is the `updatedAt` the editor started from (null: there was no page). Given, the save is refused if the page
   * has changed since, say by a suggestion accepted on the DM's phone. Left out, it replaces whatever is there.
   */
  async save(
    user: User,
    campaignId: string,
    body: string,
    base?: number | null,
  ): Promise<{ updatedAt: number }> {
    await this.requireDm(user, campaignId);
    const text = body.replace(/\r\n?/g, '\n');
    if ([...text].length > GM_NOTES_BODY_MAX)
      throw new DomainError('too_large', 'these notes are too long to save');
    const last = (await this.deps.table.getGmNotes(campaignId))?.updatedAt ?? null;
    if (base !== undefined && base !== last)
      throw new DomainError('conflict', 'these notes have changed since you started editing');
    // Always later than the last save, even within the same millisecond: it is what a later save is checked against.
    const updatedAt = Math.max(this.now(), (last ?? 0) + 1);
    await this.deps.table.putGmNotes({ campaignId, body: text, updatedAt, updatedBy: user.id });
    void this.indexNotes(campaignId, text);
    return { updatedAt };
  }

  async addFile(
    user: User,
    campaignId: string,
    input: { bytes: Buffer; name: string },
  ): Promise<GmNoteFileView> {
    await this.requireDm(user, campaignId);
    if (!this.deps.media)
      throw new DomainError(
        'conflict',
        'file storage is not configured on this server (MEDIA_DIR)',
      );
    if (input.bytes.length === 0) throw new DomainError('invalid_input', 'the file is empty');
    if (input.bytes.length > this.deps.maxFileBytes)
      throw new DomainError('too_large', 'that file is larger than this server allows');
    const detected = detectMedia(input.bytes);
    if (!detected || (detected.kind !== 'image' && detected.kind !== 'pdf'))
      throw new DomainError(
        'unsupported_media',
        'attachments are pictures (PNG, JPEG, GIF or WebP) and PDFs',
      );
    const used = await this.deps.table.campaignHandoutBytes(campaignId);
    if (used + input.bytes.length > MAX_CAMPAIGN_HANDOUT_BYTES)
      throw new DomainError('too_large', 'this campaign has used up its file storage');
    const name = input.name.trim().slice(0, 200) || 'attachment';
    const media: MediaFile = {
      id: this.newId(),
      ownerId: user.id,
      kind: detected.kind,
      mime: detected.mime,
      bytes: input.bytes.length,
      sha256: createHash('sha256').update(input.bytes).digest('hex'),
      originalName: name,
      createdAt: this.now(),
    };
    await this.deps.media.put(media.id, input.bytes);
    const file: GmNoteFile = {
      id: this.newId(),
      campaignId,
      mediaId: media.id,
      name,
      createdAt: this.now(),
    };
    try {
      await this.deps.table.putMedia(media);
      await this.deps.table.putGmNoteFile(file);
    } catch (error) {
      await this.discard(media.id);
      throw error;
    }
    // A PDF's text joins the notes' passages (the worker reads it): reindex the notes, which queues that.
    if (detected.kind === 'pdf') void this.reindexNotes(campaignId);
    return {
      id: file.id,
      mediaId: media.id,
      name,
      kind: detected.kind,
      mime: media.mime,
      bytes: media.bytes,
      createdAt: file.createdAt,
    };
  }

  private async ownFile(campaignId: string, fileId: string): Promise<GmNoteFile> {
    const file = await this.deps.table.getGmNoteFile(fileId);
    // A file of another campaign is indistinguishable from a missing one.
    if (!file || file.campaignId !== campaignId) throw new DomainError('not_found');
    return file;
  }

  async readFile(
    user: User,
    campaignId: string,
    fileId: string,
  ): Promise<{ media: MediaFile; body: MediaBody; name: string }> {
    await this.requireDm(user, campaignId);
    const file = await this.ownFile(campaignId, fileId);
    if (!this.deps.media) throw new DomainError('not_found');
    const [media, body] = await Promise.all([
      this.deps.table.getMedia(file.mediaId),
      openMedia(this.deps.media, file.mediaId),
    ]);
    if (!media || !body) throw new DomainError('not_found');
    return { media, body, name: file.name };
  }

  async removeFile(user: User, campaignId: string, fileId: string): Promise<void> {
    await this.requireDm(user, campaignId);
    const file = await this.ownFile(campaignId, fileId);
    await this.deps.table.deleteGmNoteFile(file.id);
    await this.discard(file.mediaId);
    void this.reindexNotes(campaignId);
  }

  private async discard(mediaId: string): Promise<void> {
    await this.deps.media?.delete(mediaId).catch(() => undefined);
    await this.deps.table.deleteMedia(mediaId).catch(() => undefined);
  }

  // ── Glossary ───────────────────────────────────────────────────────────

  async listGlossary(user: User, campaignId: string): Promise<GlossaryTerm[]> {
    await this.requireDm(user, campaignId);
    return this.deps.table.listGlossary(campaignId);
  }

  async addTerm(
    user: User,
    campaignId: string,
    input: { term: string; kind?: string | undefined; aliases?: string[] | undefined },
  ): Promise<GlossaryTerm> {
    await this.requireDm(user, campaignId);
    if ((await this.deps.table.listGlossary(campaignId)).length >= GLOSSARY_TERMS_MAX)
      throw new DomainError('too_large', `a glossary holds at most ${GLOSSARY_TERMS_MAX} terms`);
    const term: GlossaryTerm = {
      id: this.newId(),
      campaignId,
      ...cleanTerm(input),
      status: 'approved',
      createdAt: this.now(),
    };
    if (!(await this.deps.table.putGlossaryTerm(term)))
      throw new DomainError('conflict', 'the glossary already has that term');
    this.indexTerm(term);
    return term;
  }

  async updateTerm(
    user: User,
    campaignId: string,
    id: string,
    input: {
      term?: string;
      kind?: string;
      aliases?: string[];
      gist?: string;
      visibility?: 'table' | 'dm';
      resolved?: boolean;
    },
  ): Promise<GlossaryTerm> {
    await this.requireDm(user, campaignId);
    const current = await this.ownTerm(campaignId, id);
    const next: GlossaryTerm = {
      ...current,
      ...cleanTerm({
        term: input.term ?? current.term,
        kind: input.kind ?? current.kind,
        aliases: input.aliases ?? current.aliases,
      }),
      ...(input.gist === undefined ? {} : { gist: input.gist.trim().replace(/\s+/g, ' ') }),
      ...(input.visibility === undefined ? {} : { visibility: input.visibility }),
      ...(input.resolved === undefined ? {} : { resolved: input.resolved }),
      // Any edit makes it the DM's: from now on the AI never changes its words (key rule, Andy 2026-12-05).
      dmOwned: true,
    };
    if (!(await this.deps.table.putGlossaryTerm(next)))
      throw new DomainError('conflict', 'the glossary already has that term');
    this.indexTerm(next);
    return next;
  }

  /** Approves a suggested term (or leaves an approved one alone). */
  async approveTerm(user: User, campaignId: string, id: string): Promise<GlossaryTerm> {
    await this.requireDm(user, campaignId);
    const current = await this.ownTerm(campaignId, id);
    if (current.status === 'approved') return current;
    const next: GlossaryTerm = { ...current, status: 'approved' };
    await this.deps.table.putGlossaryTerm(next);
    this.indexTerm(next);
    return next;
  }

  /** Recall (fire-and-forget: never holds up or fails the DM's save). PDFs' text needs the worker. */
  private async indexNotes(campaignId: string, body: string): Promise<void> {
    if (!this.deps.liveIndex) return;
    const files = await this.deps.table.listGmNoteFiles(campaignId).catch(() => []);
    const kinds = await Promise.all(
      files.map((f) => this.deps.table.getMedia(f.mediaId).catch(() => undefined)),
    );
    await this.deps.liveIndex.dmNotes(
      campaignId,
      body,
      kinds.some((m) => m?.kind === 'pdf'),
    );
  }

  private async reindexNotes(campaignId: string): Promise<void> {
    const notes = await this.deps.table.getGmNotes(campaignId).catch(() => undefined);
    await this.indexNotes(campaignId, notes?.body ?? '');
  }

  private indexTerm(t: GlossaryTerm): void {
    void this.deps.liveIndex?.term({
      id: t.id,
      campaignId: t.campaignId,
      term: t.term,
      aliases: t.aliases,
      gist: t.gist ?? '',
    });
  }

  /** The AI's suggested gist for the DM's own entry: take it, or drop it. Either way it is gone. */
  async resolvePending(
    user: User,
    campaignId: string,
    id: string,
    accept: boolean,
  ): Promise<GlossaryTerm> {
    await this.requireDm(user, campaignId);
    const current = await this.ownTerm(campaignId, id);
    if (!current.pendingGist) return current;
    const next: GlossaryTerm = {
      ...current,
      ...(accept ? { gist: current.pendingGist } : {}),
      pendingGist: null,
      pendingGistRecordingId: null,
    };
    await this.deps.table.putGlossaryTerm(next);
    if (accept) this.indexTerm(next);
    return next;
  }

  /**
   * A near-miss spelling the memory call heard (0.8.2): accepting it keeps it as another way the entry is said (it
   * helps search and Recall find it); dismissing it is remembered so the same spelling does not come back.
   */
  async resolveNameSuggestion(
    user: User,
    campaignId: string,
    termId: string,
    suggestionId: string,
    accept: boolean,
  ): Promise<GlossaryTerm> {
    await this.requireDm(user, campaignId);
    const current = await this.ownTerm(campaignId, termId);
    const open = (await this.deps.table.listGlossarySuggestions(campaignId)).find(
      (s) => s.id === suggestionId && s.entryId === termId,
    );
    if (!open) throw new DomainError('not_found');
    let next = current;
    if (accept) {
      const known = new Set([current.term, ...current.aliases].map((n) => n.toLowerCase()));
      if (!known.has(open.name.toLowerCase())) {
        if (current.aliases.length >= GLOSSARY_ALIASES_MAX)
          throw new DomainError(
            'invalid_input',
            `an entry has at most ${GLOSSARY_ALIASES_MAX} other names`,
          );
        next = { ...current, aliases: [...current.aliases, open.name] };
      }
    }
    // The suggestion may name another entry the sessions made (0.8.3: a misheard name that became its own entry, found
    // later by the worker's duplicate sweep). Accepting it folds that entry in: its other names, its links and how often
    // it was seen move here, and it goes. An entry the DM wrote is never folded away; its name only becomes an alias.
    const fold = accept
      ? (await this.deps.table.listGlossary(campaignId)).find(
          (t) =>
            t.id !== current.id && !t.dmOwned && t.term.toLowerCase() === open.name.toLowerCase(),
        )
      : undefined;
    if (fold) {
      const names = new Set([next.term, ...next.aliases].map((n) => n.toLowerCase()));
      const extra = fold.aliases.filter((a) => !names.has(a.toLowerCase()));
      next = {
        ...next,
        aliases: [...next.aliases, ...extra].slice(0, GLOSSARY_ALIASES_MAX),
        ...(next.timesSeen !== undefined || fold.timesSeen !== undefined
          ? { timesSeen: (next.timesSeen ?? 0) + (fold.timesSeen ?? 0) }
          : {}),
      };
      const relations = await this.deps.table.listGlossaryRelations(campaignId);
      const pairs = new Set(relations.map((r) => `${r.fromId}|${r.toId}`));
      for (const r of relations) {
        if (r.fromId !== fold.id && r.toId !== fold.id) continue;
        const fromId = r.fromId === fold.id ? current.id : r.fromId;
        const toId = r.toId === fold.id ? current.id : r.toId;
        if (fromId !== toId && !pairs.has(`${fromId}|${toId}`)) {
          await this.deps.table.putGlossaryRelation({ ...r, id: this.newId(), fromId, toId });
          pairs.add(`${fromId}|${toId}`);
        }
        await this.deps.table.deleteGlossaryRelation(campaignId, r.id);
      }
      await this.deps.table.deleteGlossaryTerm(fold.id);
    }
    await this.deps.table.closeGlossarySuggestion(
      campaignId,
      suggestionId,
      accept ? 'accepted' : 'dismissed',
    );
    if (next !== current) {
      await this.deps.table.putGlossaryTerm(next);
      this.indexTerm(next);
    }
    return next;
  }

  /** Deletes a wrong relation (read-only otherwise in 0.8). */
  async removeRelation(user: User, campaignId: string, relationId: string): Promise<void> {
    await this.requireDm(user, campaignId);
    const { table } = this.deps;
    const gone = (await table.listGlossaryRelations(campaignId)).find((r) => r.id === relationId);
    if (!gone || !(await table.deleteGlossaryRelation(campaignId, relationId)))
      throw new DomainError('not_found');
    await table.rememberRemovedLink(campaignId, gone.fromId, gone.toId);
  }

  /** What the routes serve (row 4): each term with its memory fields, relations and session numbers. */
  async entries(campaignId: string, terms: GlossaryTerm[]): Promise<GlossaryEntry[]> {
    const relations = await this.deps.table.listGlossaryRelations(campaignId);
    const names = new Map(
      (await this.deps.table.listGlossary(campaignId)).map((t) => [t.id, t.term]),
    );
    const suggestions = await this.deps.table.listGlossarySuggestions(campaignId);
    const numbers = (await this.deps.recordingNumbers?.(campaignId)) ?? new Map<string, number>();
    const seen = (recordingId: string | null | undefined) =>
      recordingId && numbers.has(recordingId)
        ? { recordingId, number: numbers.get(recordingId)! }
        : null;
    return terms.map((t) => ({
      id: t.id,
      term: t.term,
      kind: t.kind,
      aliases: t.aliases,
      status: t.status,
      gist: t.gist ?? '',
      source: t.source ?? 'dm',
      visibility: t.visibility ?? 'dm',
      resolved: t.resolved ?? false,
      // Protocol 7's memory fields: declared in 0.9.0, stored and editable from 0.9.3.
      flagged: false,
      tags: [],
      parentId: null,
      firstSeen: seen(t.firstRecordingId),
      lastSeen: seen(t.lastRecordingId),
      timesSeen: t.timesSeen ?? 0,
      timesRecalled: t.timesRecalled ?? 0,
      relations: relations
        .filter((r) => r.fromId === t.id || r.toId === t.id)
        .map((r) => {
          const otherId = r.fromId === t.id ? r.toId : r.fromId;
          return {
            id: r.id,
            otherId,
            otherName: names.get(otherId) ?? '',
            fact: r.fact,
            kind: 'fact' as const,
            lastSeen: seen(r.lastRecordingId),
          };
        }),
      pendingGist: t.pendingGist
        ? { text: t.pendingGist, recordingId: t.pendingGistRecordingId ?? null }
        : null,
      nameSuggestions: suggestions
        .filter((s) => s.entryId === t.id)
        .map((s) => ({ id: s.id, name: s.name, gist: s.gist, session: seen(s.recordingId) })),
    }));
  }

  /** Removes a term, or turns a suggestion down. */
  async removeTerm(user: User, campaignId: string, id: string): Promise<void> {
    await this.requireDm(user, campaignId);
    await this.ownTerm(campaignId, id);
    await this.deps.table.deleteGlossaryTerm(id);
  }

  private async ownTerm(campaignId: string, id: string): Promise<GlossaryTerm> {
    const term = await this.deps.table.getGlossaryTerm(id);
    if (!term || term.campaignId !== campaignId) throw new DomainError('not_found');
    return term;
  }
}

/** Trims and checks a term and its aliases: 1 to 100 characters each, at most ten aliases, none repeated. */
function cleanTerm(input: {
  term: string;
  kind?: string | undefined;
  aliases?: string[] | undefined;
}): {
  term: string;
  kind: GlossaryKind;
  aliases: string[];
} {
  const term = input.term.trim().replace(/\s+/g, ' ');
  if (term.length < 1 || term.length > GLOSSARY_TERM_MAX)
    throw new DomainError('invalid_input', `a term is 1 to ${GLOSSARY_TERM_MAX} characters`);
  const kind = input.kind ?? 'other';
  if (!isGlossaryKind(kind)) throw new DomainError('invalid_input', 'unknown kind of term');
  const seen = new Set([term.toLowerCase()]);
  const aliases: string[] = [];
  for (const raw of input.aliases ?? []) {
    const alias = raw.trim().replace(/\s+/g, ' ');
    if (alias === '' || seen.has(alias.toLowerCase())) continue;
    if (alias.length > GLOSSARY_TERM_MAX)
      throw new DomainError('invalid_input', `an alias is at most ${GLOSSARY_TERM_MAX} characters`);
    seen.add(alias.toLowerCase());
    aliases.push(alias);
  }
  if (aliases.length > GLOSSARY_ALIASES_MAX)
    throw new DomainError('invalid_input', `a term has at most ${GLOSSARY_ALIASES_MAX} aliases`);
  return { term, kind, aliases };
}
