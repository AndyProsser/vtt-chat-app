import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

import {
  MAX_CAMPAIGN_HANDOUT_BYTES,
  MAX_HANDOUT_BYTES,
  MAX_HANDOUT_IMAGES,
  MAX_TEXT_HANDOUT_CHARS,
} from '../../consts/index.js';
import { DomainError } from '../errors.js';
import { capOriginal, deleteWithPreview, makePreview, previewId } from '../media/handoutPreview.js';
import {
  detectMedia,
  openMedia,
  type MediaBody,
  type MediaStorage,
} from '../media/mediaStorage.js';
import type { Store } from '../store/store.js';
import type { User } from '../../types/index.js';
import type {
  Handout,
  HandoutKind,
  HandoutMarks,
  MediaFile,
  TableStore,
  Viewer,
} from './tableStore.js';
import type { RecallLive } from '../recall/liveIndex.js';

/** The welcome handout answers to the welcome screen alone: any other route that would change who sees it says so. */
function refuseWelcome(h: Handout, what: string): void {
  if (h.welcome) throw new DomainError('conflict', `the welcome handout cannot be ${what}`);
}

const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 24;

/** Tags as the DM typed them: lowercase, without a leading #, no blanks or repeats, at most eight. */
function cleanTags(tags: string[]): string[] {
  const out = [
    ...new Set(tags.map((t) => t.trim().replace(/^#+/, '').trim().toLowerCase()).filter(Boolean)),
  ];
  if (out.some((t) => [...t].length > MAX_TAG_LENGTH)) {
    throw new DomainError('invalid_input', `a tag is at most ${MAX_TAG_LENGTH} characters`);
  }
  return out.slice(0, MAX_TAGS);
}

export interface HandoutDeps {
  store: Store;
  table: TableStore;
  media: MediaStorage | undefined;
  /** Recall's live writes (0.8.0). */
  liveIndex?: RecallLive;
  now?: () => number;
  newId?: () => string;
}

/** Who a handout was just shown to, for the live notification. */
export interface Audience {
  everyone: boolean;
  userIds: string[];
}

/**
 * Handouts, maps, images and text snippets. The DM prepares them as drafts (visible to the DM only)
 * and shows them to everyone or to chosen players; players read only what has been shown to them.
 * Files are checked by their actual bytes, size-limited, and counted against a per-campaign quota.
 */
export class HandoutService {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: HandoutDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  private async viewer(user: User, campaignId: string): Promise<Viewer> {
    const m = await this.deps.store.getMembership(campaignId, user.id);
    if (!m) throw new DomainError('forbidden', 'not a member of this campaign');
    return { userId: user.id, isDm: m.role === 'dm' };
  }

  /** Whether `user` is this campaign's DM (not a member at all is `forbidden`). */
  async isDm(user: User, campaignId: string): Promise<boolean> {
    return (await this.viewer(user, campaignId)).isDm;
  }

  /** Throws unless `user` is this campaign's DM. Public so an upload route can ask before it reads the body. */
  async requireDm(user: User, campaignId: string): Promise<void> {
    if (!(await this.viewer(user, campaignId)).isDm) {
      throw new DomainError('forbidden', 'only the DM can do that');
    }
  }

  async createText(
    user: User,
    campaignId: string,
    input: { title: string; body: string },
  ): Promise<Handout> {
    await this.requireDm(user, campaignId);
    const title = input.title.trim();
    if (title.length < 1 || title.length > 200)
      throw new DomainError('invalid_input', 'title must be 1–200 characters');
    if (input.body.length < 1 || input.body.length > MAX_TEXT_HANDOUT_CHARS) {
      throw new DomainError('invalid_input', `text must be 1–${MAX_TEXT_HANDOUT_CHARS} characters`);
    }
    const handout: Handout = {
      id: this.newId(),
      campaignId,
      title,
      kind: 'text',
      body: input.body,
      mediaIds: [],
      visibility: 'dm',
      recipients: [],
      createdBy: user.id,
      createdAt: this.now(),
      tags: [],
    };
    await this.save(handout);
    return handout;
  }

  async createFile(
    user: User,
    campaignId: string,
    input: {
      title: string;
      kind: Exclude<HandoutKind, 'text'>;
      bytes: Buffer;
      originalName: string;
    },
  ): Promise<Handout> {
    await this.requireDm(user, campaignId);
    const title = input.title.trim();
    if (title.length < 1 || title.length > 200)
      throw new DomainError('invalid_input', 'title must be 1–200 characters');
    const media = await this.storeFile(
      user,
      campaignId,
      input,
      input.kind === 'pdf' ? 'pdf' : 'image',
    );
    try {
      const handout: Handout = {
        id: this.newId(),
        campaignId,
        title,
        // Pictures and maps are the same thing now: a set of pictures.
        kind: input.kind === 'pdf' ? 'pdf' : 'image',
        body: null,
        mediaIds: [media.id],
        visibility: 'dm',
        recipients: [],
        createdBy: user.id,
        createdAt: this.now(),
        tags: [],
      };
      await this.save(handout);
      return handout;
    } catch (error) {
      await this.discard(media.id);
      throw error;
    }
  }

  /** Adds a picture to the end of a picture handout (never to a note or a PDF). */
  async addImage(
    user: User,
    campaignId: string,
    handoutId: string,
    input: { bytes: Buffer; originalName: string },
  ): Promise<Handout> {
    await this.requireDm(user, campaignId);
    const current = await this.own(campaignId, handoutId);
    if (current.kind !== 'image' && current.kind !== 'map')
      throw new DomainError('invalid_input', 'only a picture handout can take more pictures');
    if (current.mediaIds.length >= MAX_HANDOUT_IMAGES)
      throw new DomainError(
        'invalid_input',
        `a handout holds at most ${MAX_HANDOUT_IMAGES} pictures`,
      );
    const media = await this.storeFile(user, campaignId, input, 'image');
    try {
      const next: Handout = { ...current, mediaIds: [...current.mediaIds, media.id] };
      await this.save(next);
      return next;
    } catch (error) {
      await this.discard(media.id);
      throw error;
    }
  }

  /** Takes one picture out of a set (never the last: delete the handout instead). The rest close up. */
  async removeImage(
    user: User,
    campaignId: string,
    handoutId: string,
    index: number,
  ): Promise<Handout> {
    await this.requireDm(user, campaignId);
    const current = await this.own(campaignId, handoutId);
    this.requirePictureSet(current);
    const mediaId = current.mediaIds[index];
    if (mediaId === undefined) throw new DomainError('not_found');
    if (current.mediaIds.length <= 1)
      throw new DomainError(
        'invalid_input',
        'a handout needs at least one picture; delete it instead',
      );
    const next: Handout = { ...current, mediaIds: current.mediaIds.filter((_, i) => i !== index) };
    await this.save(next);
    await this.deps.table.deleteMedia(mediaId);
    if (this.deps.media) await deleteWithPreview(this.deps.media, mediaId);
    return next;
  }

  /** Puts a set's pictures in a new order: `order[i]` is the old position of the picture that is now `i`. */
  async reorderImages(
    user: User,
    campaignId: string,
    handoutId: string,
    order: number[],
  ): Promise<Handout> {
    await this.requireDm(user, campaignId);
    const current = await this.own(campaignId, handoutId);
    this.requirePictureSet(current);
    const n = current.mediaIds.length;
    const shuffle =
      order.length === n &&
      new Set(order).size === n &&
      order.every((i) => Number.isInteger(i) && i >= 0 && i < n);
    if (!shuffle) throw new DomainError('invalid_input', 'the order must list each picture once');
    const next: Handout = { ...current, mediaIds: order.map((i) => current.mediaIds[i]!) };
    await this.save(next);
    return next;
  }

  private requirePictureSet(handout: Handout): void {
    if (handout.kind !== 'image' && handout.kind !== 'map')
      throw new DomainError('invalid_input', 'only a picture handout has pictures to change');
  }

  /** Checks and stores one uploaded file, returning its record. */
  private async storeFile(
    user: User,
    campaignId: string,
    input: { bytes: Buffer; originalName: string },
    wanted: 'image' | 'pdf',
  ): Promise<MediaFile> {
    if (!this.deps.media)
      throw new DomainError(
        'conflict',
        'file storage is not configured on this server (MEDIA_DIR)',
      );
    if (input.bytes.length === 0) throw new DomainError('invalid_input', 'the file is empty');
    if (input.bytes.length > MAX_HANDOUT_BYTES)
      throw new DomainError('too_large', 'that file is too large');
    const detected = detectMedia(input.bytes);
    if (!detected || detected.kind !== wanted) {
      throw new DomainError(
        'unsupported_media',
        `that is not a supported ${wanted === 'pdf' ? 'PDF' : 'image (PNG, JPEG, GIF or WebP)'}`,
      );
    }
    // A picture beyond 4096 px on its longest side is reduced (0.9.4); within it, the very same bytes are kept.
    // One that cannot be read is kept as it is: the upload is not refused for it.
    const bytes =
      detected.kind === 'image'
        ? await capOriginal(input.bytes, detected.mime).catch(() => input.bytes)
        : input.bytes;
    const used = await this.deps.table.campaignHandoutBytes(campaignId);
    if (used + bytes.length > MAX_CAMPAIGN_HANDOUT_BYTES) {
      throw new DomainError('too_large', 'this campaign has used up its file storage');
    }
    const media: MediaFile = {
      id: this.newId(),
      ownerId: user.id,
      kind: detected.kind,
      mime: detected.mime,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      originalName: input.originalName.slice(0, 200),
      createdAt: this.now(),
    };
    await this.deps.media.put(media.id, bytes);
    try {
      await this.deps.table.putMedia(media);
    } catch (error) {
      await this.discard(media.id);
      throw error;
    }
    // The preview a list or a phone will ask for, made now. Best effort: a picture that cannot be shrunk is
    // served as it is, and the upload has already succeeded.
    if (detected.kind === 'image') {
      await makePreview(bytes)
        .then((preview) => this.deps.media?.put(previewId(media.id), preview))
        .catch(() => undefined);
    }
    return media;
  }

  /**
   * The campaign's welcome handout (protocol 7): a text note shared with everyone, flagged so the share and hide
   * controls, and a player's unpin and archive, leave it alone. One per campaign; the welcome service decides when.
   */
  async createWelcome(
    user: User,
    campaignId: string,
    input: { title: string; body: string },
  ): Promise<Handout> {
    const made = await this.createText(user, campaignId, input);
    const welcome: Handout = { ...made, visibility: 'all', welcome: true };
    await this.save(welcome);
    return welcome;
  }

  /** Don't leave an orphaned file behind if a database write failed. */
  /** Every handout write goes through here, so Recall sees each change (fire-and-forget). */
  private async save(handout: Handout): Promise<void> {
    await this.deps.table.putHandout(handout);
    this.index(handout);
  }

  private index(h: Handout): void {
    void this.deps.liveIndex?.handout({
      id: h.id,
      campaignId: h.campaignId,
      title: h.title,
      body: h.body,
      tags: h.tags,
      visibility: h.visibility,
      hasPdf: h.kind === 'pdf',
    });
  }

  private async discard(mediaId: string): Promise<void> {
    if (this.deps.media) await deleteWithPreview(this.deps.media, mediaId).catch(() => undefined);
    await this.deps.table.deleteMedia(mediaId).catch(() => undefined);
  }

  /** Shows a handout to everyone, or to the listed members only. Returns who it was shown to. */
  async show(
    user: User,
    campaignId: string,
    handoutId: string,
    to: 'all' | string[],
  ): Promise<{ handout: Handout; audience: Audience }> {
    await this.requireDm(user, campaignId);
    const handout = await this.own(campaignId, handoutId);
    refuseWelcome(handout, 'shared by hand: it goes to every player on its own');
    let next: Handout;
    if (to === 'all') {
      next = { ...handout, visibility: 'all', recipients: [] };
    } else {
      const ids = [...new Set(to)];
      if (ids.length === 0) throw new DomainError('invalid_input', 'choose at least one player');
      for (const id of ids) {
        if (!(await this.deps.store.getMembership(campaignId, id))) {
          throw new DomainError(
            'invalid_input',
            'every recipient must be a member of this campaign',
          );
        }
      }
      next = { ...handout, visibility: 'some', recipients: ids };
    }
    await this.save(next);
    return { handout: next, audience: { everyone: to === 'all', userIds: next.recipients } };
  }

  /** Takes a handout back to a DM-only draft. */
  async hide(user: User, campaignId: string, handoutId: string): Promise<Handout> {
    await this.requireDm(user, campaignId);
    const current = await this.own(campaignId, handoutId);
    refuseWelcome(current, 'taken back: delete it instead');
    const next: Handout = {
      ...current,
      visibility: 'dm',
      recipients: [],
    };
    await this.save(next);
    return next;
  }

  /** Renames a handout and/or rewrites its text (text handouts only). The DM only. */
  async update(
    user: User,
    campaignId: string,
    handoutId: string,
    changes: { title?: string; text?: string; tags?: string[] },
  ): Promise<Handout> {
    await this.requireDm(user, campaignId);
    const current = await this.own(campaignId, handoutId);
    const next: Handout = { ...current };
    if (changes.title !== undefined) {
      const title = changes.title.trim();
      if (title.length < 1 || title.length > 200)
        throw new DomainError('invalid_input', 'title must be 1–200 characters');
      next.title = title;
    }
    if (changes.text !== undefined) {
      // A note's text is required; a picture or PDF may carry a caption, or none.
      const optional = current.kind !== 'text';
      if (changes.text.length > MAX_TEXT_HANDOUT_CHARS || (!optional && changes.text.length < 1)) {
        throw new DomainError(
          'invalid_input',
          `text must be ${optional ? 0 : 1}–${MAX_TEXT_HANDOUT_CHARS} characters`,
        );
      }
      next.body = optional && changes.text.trim() === '' ? null : changes.text;
    }
    if (changes.tags !== undefined) next.tags = cleanTags(changes.tags);
    await this.save(next);
    return next;
  }

  /** This person's pin and archive marks on a campaign's handouts, by handout id. */
  async marksFor(user: User, campaignId: string): Promise<Map<string, HandoutMarks>> {
    await this.viewer(user, campaignId);
    return this.deps.table.listHandoutMarks(campaignId, user.id);
  }

  /** Pins or archives a handout for this person only; they must be able to see it. */
  async setMarks(
    user: User,
    campaignId: string,
    handoutId: string,
    changes: Partial<HandoutMarks>,
  ): Promise<HandoutMarks> {
    const handout = await this.get(user, campaignId, handoutId);
    // Players cannot lose it: it is always pinned and never archived for them. The DM's own marks are their own.
    if (handout.welcome && !(await this.viewer(user, campaignId)).isDm) {
      if (changes.pinned === false || changes.archived === true) {
        throw new DomainError(
          'conflict',
          'the welcome handout stays pinned and cannot be archived',
        );
      }
    }
    const current = (await this.deps.table.listHandoutMarks(campaignId, user.id)).get(handout.id);
    const next: HandoutMarks = {
      pinned: changes.pinned ?? current?.pinned ?? false,
      archived: changes.archived ?? current?.archived ?? false,
      readAt: current?.readAt ?? null,
    };
    await this.deps.table.setHandoutMarks(handout.id, user.id, next);
    return next;
  }

  /** A player marks a handout they may see as read (idempotent), or unread again. The DM has no read state. */
  async setRead(user: User, campaignId: string, handoutId: string, read: boolean): Promise<void> {
    const handout = await this.get(user, campaignId, handoutId);
    const viewer = await this.viewer(user, campaignId);
    if (viewer.isDm) throw new DomainError('forbidden', 'only players keep a read mark');
    const current = (await this.deps.table.listHandoutMarks(campaignId, user.id)).get(handout.id);
    if (read && current?.readAt) return;
    await this.deps.table.setHandoutMarks(handout.id, user.id, {
      pinned: current?.pinned ?? false,
      archived: current?.archived ?? false,
      readAt: read ? this.now() : null,
    });
  }

  /**
   * Someone a handout was shown to passes it to the whole party (all or nothing). Anyone who may not see it
   * gets the same not-found as for a handout that does not exist.
   */
  async shareWithParty(
    user: User,
    campaignId: string,
    handoutId: string,
  ): Promise<{ handout: Handout; audience: Audience }> {
    await this.viewer(user, campaignId);
    const seen = await this.deps.table.getHandout(handoutId);
    if (seen?.campaignId === campaignId && seen.welcome)
      refuseWelcome(seen, 'shared by hand: every player already has it');
    // One conditional update, not read-then-write: if the DM hides or changes it meanwhile, this does nothing.
    const widened = await this.deps.table.widenHandoutToParty(campaignId, handoutId, user.id);
    if (!widened) throw new DomainError('not_found');
    this.index(widened);
    return { handout: widened, audience: { everyone: true, userIds: [] } };
  }

  list(user: User, campaignId: string): Promise<Handout[]> {
    return this.viewer(user, campaignId).then((v) => this.deps.table.listHandouts(campaignId, v));
  }

  /** One handout, only if this person may see it; otherwise exactly as if it did not exist. */
  async get(user: User, campaignId: string, handoutId: string): Promise<Handout> {
    const viewer = await this.viewer(user, campaignId);
    const visible = (await this.deps.table.listHandouts(campaignId, viewer)).find(
      (h) => h.id === handoutId,
    );
    if (!visible) throw new DomainError('not_found');
    return visible;
  }

  async readFile(
    user: User,
    campaignId: string,
    handoutId: string,
    index = 0,
  ): Promise<{ media: MediaFile; body: MediaBody }> {
    const handout = await this.get(user, campaignId, handoutId);
    const mediaId = handout.mediaIds[index];
    if (!mediaId || !this.deps.media) throw new DomainError('not_found');
    const [media, body] = await Promise.all([
      this.deps.table.getMedia(mediaId),
      openMedia(this.deps.media, mediaId),
    ]);
    if (!media || !body) throw new DomainError('not_found');
    return { media, body };
  }

  /** Pictures whose preview could not be made: served as they are, and not tried again until the server restarts. */
  private readonly unreadable = new Set<string>();

  /**
   * A picture's preview (0.9.4), under exactly the access `readFile` checks. A picture saved before previews existed
   * gets its preview the first time it is asked for, and keeps it. One that cannot be read is served as it is.
   */
  async readPreview(
    user: User,
    campaignId: string,
    handoutId: string,
    index = 0,
  ): Promise<{ media: { mime: string }; body: MediaBody }> {
    const original = await this.readFile(user, campaignId, handoutId, index);
    if (original.media.kind !== 'image') {
      throw new DomainError('not_found');
    }
    const storage = this.deps.media!;
    const mediaId = original.media.id;
    const stored = await openMedia(storage, previewId(mediaId));
    if (stored) {
      return { media: { mime: 'image/webp' }, body: stored };
    }
    if (!this.unreadable.has(mediaId)) {
      try {
        const bytes = await storage.get(mediaId);
        if (bytes) {
          const preview = await makePreview(bytes);
          await storage.put(previewId(mediaId), preview);
          return {
            media: { mime: 'image/webp' },
            body: { size: preview.length, stream: () => Readable.from([preview]) },
          };
        }
      } catch {
        this.unreadable.add(mediaId);
      }
    }
    return original;
  }

  async delete(user: User, campaignId: string, handoutId: string): Promise<void> {
    await this.requireDm(user, campaignId);
    const handout = await this.own(campaignId, handoutId);
    await this.deps.table.deleteHandout(handout.id);
    void this.deps.liveIndex?.handoutDeleted(campaignId, handout.id);
    for (const mediaId of handout.mediaIds) {
      await this.deps.table.deleteMedia(mediaId);
      if (this.deps.media) await deleteWithPreview(this.deps.media, mediaId);
    }
  }

  private async own(campaignId: string, handoutId: string): Promise<Handout> {
    const handout = await this.deps.table.getHandout(handoutId);
    if (!handout || handout.campaignId !== campaignId) throw new DomainError('not_found');
    return handout;
  }
}
