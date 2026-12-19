import { createHash, randomUUID } from 'node:crypto';

import sharp from 'sharp';

import {
  characterIdFromUrl,
  characterSheetUrl,
  fetchCharacter,
  portraitAllowed,
  PORTRAIT_HOSTS,
  type DdbCharacter,
  type FetchLike,
  type FetchOutcome,
} from '@vtt-chat-app/ddb';
import type { PortraitStore } from '@vtt-chat-app/ai';

import {
  AVATAR_PIXELS,
  MAX_AVATAR_BYTES,
  MAX_PORTRAIT_DOWNLOAD_BYTES,
} from '../../consts/index.js';
import type { CampaignService } from '../campaigns/campaignService.js';
import { DomainError } from '../errors.js';
import { detectMedia, type MediaStorage } from '../media/mediaStorage.js';
import type { CharacterSnapshot, Store } from '../store/store.js';
import type { Character, User } from '../../types/index.js';

export interface DdbSyncDeps {
  store: Store;
  campaigns: CampaignService;
  media?: MediaStorage;
  /** Off by default: the sync reaches out to a third party, so the operator must opt in. */
  enabled: boolean;
  intervalMs: number;
  /** Where the sheet's own writing is kept for the portrait; absent (no database): portraits are off. */
  stories?: Pick<PortraitStore, 'putStory' | 'unreadStories'>;
  /** Asks the worker to read the campaign's changed stories. */
  enqueuePortraitRead?: (campaignId: string) => Promise<void>;
  /** Called when a sync changed a character, so live clients refresh the roster. */
  onChanged?: (campaignId: string) => void;
  now?: () => number;
  fetchSheet?: (id: string) => Promise<FetchOutcome>;
  fetchImage?: (url: string) => Promise<Buffer | undefined>;
}

export type SyncResult =
  'updated' | 'unchanged' | 'private' | 'not_found' | 'unavailable' | 'unreadable';

const REASON_TEXT: Record<string, string> = {
  private: 'that character is private: on D&D Beyond, set its sharing to public',
  not_found: 'D&D Beyond has no character with that id',
  unavailable: 'D&D Beyond could not be reached just now; try again shortly',
  unreadable: 'D&D Beyond sent something this app does not understand',
};

/**
 * Keeps a character in step with its public D&D Beyond sheet: name, race, class, level and portrait.
 * A link is made by the player, refreshed on demand or on a timer, and removed by the player; nothing
 * here touches D&D Beyond unless a player linked a character and the operator enabled the sync.
 */
export class DdbSyncService {
  private readonly now: () => number;
  private readonly fetchSheet: (id: string) => Promise<FetchOutcome>;
  private readonly fetchImage: (url: string) => Promise<Buffer | undefined>;

  constructor(private readonly deps: DdbSyncDeps) {
    this.now = deps.now ?? Date.now;
    this.fetchSheet =
      deps.fetchSheet ?? ((id) => fetchCharacter(id, fetch as unknown as FetchLike));
    this.fetchImage = deps.fetchImage ?? defaultFetchImage;
  }

  get enabled(): boolean {
    return this.deps.enabled;
  }

  /** Links one of the caller's characters to a sheet and reads it straight away. */
  async link(user: User, campaignId: string, characterId: string, url: string): Promise<Character> {
    this.requireEnabled();
    const mine = await this.ownCharacter(user, campaignId, characterId);
    const id = characterIdFromUrl(url);
    if (!id) throw new DomainError('invalid_input', 'that is not a D&D Beyond character link');
    const outcome = await this.fetchSheet(id);
    if (!outcome.ok) throw new DomainError('invalid_input', REASON_TEXT[outcome.reason]!);
    // A fresh link forgets the old portrait source so the new sheet's portrait is imported.
    const linked: Character = {
      ...mine,
      sourceUrl: characterSheetUrl(id),
      sourceAvatar: null,
      sheet: null,
    };
    return this.apply(linked, outcome.character);
  }

  /**
   * Adds a character from a D&D Beyond link in one step (0.6.0): the sheet is read **first**, so a private sheet, a
   * wrong link or an outage leaves nothing behind, then the character is made already filled in and linked.
   */
  async createLinked(user: User, campaignId: string, url: string): Promise<Character> {
    this.requireEnabled();
    const id = characterIdFromUrl(url);
    if (!id) throw new DomainError('invalid_input', 'that is not a D&D Beyond character link');
    const outcome = await this.fetchSheet(id);
    if (!outcome.ok) throw new DomainError('invalid_input', REASON_TEXT[outcome.reason]!);
    const made = await this.deps.campaigns.addCharacter(user, campaignId, {
      name: outcome.character.name,
      className: null,
      race: null,
      level: null,
      avatarUrl: null,
    });
    try {
      return await this.apply(
        { ...made, sourceUrl: characterSheetUrl(id), sourceAvatar: null, sheet: null },
        outcome.character,
      );
    } catch (error) {
      await this.deps.campaigns.deleteCharacter(user, campaignId, made.id).catch(() => undefined);
      throw error;
    }
  }

  async unlink(user: User, campaignId: string, characterId: string): Promise<Character> {
    this.requireEnabled();
    const mine = await this.ownCharacter(user, campaignId, characterId);
    const next: Character = {
      ...mine,
      sourceUrl: null,
      syncedAt: null,
      sourceAvatar: null,
      sheet: null,
    };
    await this.deps.store.putCharacter(next);
    this.deps.onChanged?.(next.campaignId);
    return next;
  }

  /** "Sync now" from the character screen. */
  async syncNow(user: User, campaignId: string, characterId: string): Promise<Character> {
    this.requireEnabled();
    const mine = await this.ownCharacter(user, campaignId, characterId);
    if (!mine.sourceUrl) throw new DomainError('invalid_input', 'this character is not linked');
    const result = await this.syncCharacter(mine);
    if (result !== 'updated' && result !== 'unchanged')
      throw new DomainError('invalid_input', REASON_TEXT[result]!);
    return (await this.deps.store.getCharacter(characterId)) ?? mine;
  }

  /** The timer's work: every linked character not read within the interval, one at a time. */
  async syncDue(): Promise<number> {
    if (!this.deps.enabled) return 0;
    const cutoff = this.now() - this.deps.intervalMs;
    let done = 0;
    for (const character of await this.deps.store.listLinkedCharacters()) {
      if (character.syncedAt !== null && character.syncedAt > cutoff) continue;
      await this.syncCharacter(character).catch(() => undefined);
      done += 1;
    }
    return done;
  }

  /**
   * Keeps how each player's linked character reads as a recording starts, runs or stops, and brings the roster up to date
   * from the same reading. Returns how many were kept. A sheet that cannot be read is simply missing: nothing here
   * holds up the recording, which the caller does not wait for.
   */
  async snapshot(
    campaignId: string,
    recordingId: string,
    phase: CharacterSnapshot['phase'],
  ): Promise<number> {
    if (!this.deps.enabled) return 0;
    const { store } = this.deps;
    const takenAt = this.now();
    const players = (await store.listMemberships(campaignId)).filter((m) => m.role === 'player');
    const kept = await Promise.allSettled(
      players.map(async (m) => {
        if (!m.activeCharacterId) return false;
        const character = await store.getCharacter(m.activeCharacterId);
        const id = character?.sourceUrl ? characterIdFromUrl(character.sourceUrl) : undefined;
        if (!character || !id) return false;
        const outcome = await this.fetchSheet(id);
        if (!outcome.ok) return false;
        const { state } = outcome.character;
        if (state)
          await store.putCharacterSnapshot({
            recordingId,
            characterId: character.id,
            phase,
            state,
            takenAt,
          });
        // The read takes seconds: build on the character as it is now, and leave one unlinked or relinked alone.
        const current = await store.getCharacter(character.id);
        if (current?.sourceUrl === character.sourceUrl)
          await this.apply(current, outcome.character);
        return state !== null;
      }),
    );
    return kept.filter((r) => r.status === 'fulfilled' && r.value).length;
  }

  async syncCharacter(character: Character): Promise<SyncResult> {
    const id = character.sourceUrl ? characterIdFromUrl(character.sourceUrl) : undefined;
    if (!id) return 'unreadable';
    const outcome = await this.fetchSheet(id);
    // A failure keeps the last good data and leaves syncedAt alone, so the next tick tries again.
    if (!outcome.ok) return outcome.reason;
    const before = JSON.stringify(character);
    const after = await this.apply(character, outcome.character);
    return JSON.stringify(after) === before ? 'unchanged' : 'updated';
  }

  private async apply(character: Character, sheet: DdbCharacter): Promise<Character> {
    let { avatarUrl, sourceAvatar } = character;
    // The sheet's portrait always wins while linked (decided 2026-11-18). It is imported when it changed, and again
    // when we have no picture for the character (an earlier import failed), so a failure retries on the next sync.
    if (sheet.portraitUrl && (sheet.portraitUrl !== sourceAvatar || !avatarUrl)) {
      const stored = await this.importPortrait(sheet.portraitUrl);
      if (stored) {
        avatarUrl = stored;
        sourceAvatar = sheet.portraitUrl;
      }
    }
    const next: Character = {
      ...character,
      name: sheet.name,
      race: sheet.race ?? character.race,
      className: sheet.className ?? character.className,
      level: sheet.level ?? character.level,
      avatarUrl,
      sourceAvatar,
      // A sheet that stops parsing keeps the last good numbers, like every other field.
      sheet: sheet.sheet ?? character.sheet,
      syncedAt: this.now(),
    };
    await this.deps.store.putCharacter(next);
    const changed =
      JSON.stringify({ ...next, syncedAt: 0 }) !== JSON.stringify({ ...character, syncedAt: 0 });
    if (changed) this.deps.onChanged?.(next.campaignId);
    await this.keepStory(next, sheet);
    return next;
  }

  /** Never fails or holds up a sync: the portrait is a nicety, and the next sync tries again. */
  private async keepStory(character: Character, sheet: DdbCharacter): Promise<void> {
    const { stories, enqueuePortraitRead } = this.deps;
    if (!stories) return;
    try {
      const fields: Record<string, string> = { ...sheet.story };
      const hash = createHash('sha256').update(JSON.stringify(fields)).digest('hex');
      const changed = await stories.putStory(character.id, fields, hash, this.now());
      // Also when an earlier read gave nothing usable and left a story unread.
      const unread = async () =>
        (await stories.unreadStories(character.campaignId)).some(
          (s) => s.characterId === character.id,
        );
      if (changed || (await unread())) await enqueuePortraitRead?.(character.campaignId);
    } catch (error) {
      console.warn(`[backend] could not keep a character's story: ${String(error)}`);
    }
  }

  /**
   * Fetches the portrait into our own storage (the app never loads from the open web), shrunk to the same
   * 256-pixel square the apps make for a picture the player picks. D&D Beyond serves the original upload (often a
   * megabyte or more) whatever size the address asks for, so it must be shrunk here.
   */
  private async importPortrait(url: string): Promise<string | undefined> {
    const { media } = this.deps;
    if (!media || !portraitAllowed(url, PORTRAIT_HOSTS)) return undefined;
    const bytes = await this.fetchImage(url).catch(() => undefined);
    if (!bytes || bytes.length === 0 || bytes.length > MAX_PORTRAIT_DOWNLOAD_BYTES)
      return undefined;
    if (detectMedia(bytes)?.kind !== 'image') return undefined;
    const small = await sharp(bytes, { limitInputPixels: 64_000_000 })
      .rotate()
      .resize(AVATAR_PIXELS, AVATAR_PIXELS, { fit: 'cover', position: 'attention' })
      .webp({ quality: 85 })
      .toBuffer()
      .catch(() => undefined);
    if (!small || small.length > MAX_AVATAR_BYTES) return undefined;
    const id = randomUUID();
    await media.put(id, small);
    return `avatar:${id}`;
  }

  private requireEnabled(): void {
    if (!this.deps.enabled)
      throw new DomainError('not_found', 'D&D Beyond sync is not enabled on this server');
  }

  private async ownCharacter(
    user: User,
    campaignId: string,
    characterId: string,
  ): Promise<Character> {
    await this.deps.campaigns.listMyCharacters(user, campaignId); // membership check
    const c = await this.deps.store.getCharacter(characterId);
    if (!c || c.userId !== user.id || c.campaignId !== campaignId)
      throw new DomainError('not_found');
    return c;
  }
}

async function defaultFetchImage(url: string): Promise<Buffer | undefined> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
    headers: { 'User-Agent': 'vtt-chat-app character sync' },
  });
  if (!response.ok) return undefined;
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > MAX_PORTRAIT_DOWNLOAD_BYTES) return undefined;
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.length <= MAX_PORTRAIT_DOWNLOAD_BYTES ? bytes : undefined;
}
