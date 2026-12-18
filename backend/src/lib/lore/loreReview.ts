import {
  GLOSSARY_ALIASES_MAX,
  readSection,
  writeSection,
  type LoreAnswer,
  type LoreItemBody,
  type LoreReviewItem,
} from '@vtt-chat-app/shared';

import type { User } from '../../types/index.js';
import { DomainError } from '../errors.js';
import type { MediaStorage } from '../media/mediaStorage.js';
import type { HandoutService } from '../table/handoutService.js';
import type { LootService } from '../table/lootService.js';
import type { GmNotesService } from '../table/gmNotesService.js';
import type { LoreItemRecord, LoreStore } from './loreStore.js';

export interface LoreReviewDeps {
  lore: LoreStore;
  /** What an accepted card is written through: the same notes and glossary the DM edits by hand, with its checks. */
  gm: GmNotesService;
  /** Where accepted handout drafts go. Absent on a server with no file storage. */
  handouts?: HandoutService | undefined;
  /** Where accepted loot goes: the DM's shelf. */
  loot?: LootService | undefined;
  media?: MediaStorage | undefined;
}

/** The suggestions a build left for the DM, and what accepting one does. DM only (the notes service checks too). */
export class LoreReview {
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: LoreReviewDeps) {}

  async list(user: User, campaignId: string): Promise<LoreReviewItem[]> {
    const { body } = await this.deps.gm.get(user, campaignId);
    const [items, sources] = await Promise.all([
      this.deps.lore.listItems(campaignId, 'waiting'),
      this.deps.lore.listSources(campaignId),
    ]);
    const titles = new Map(sources.map((s) => [s.id, s.title]));
    return items.flatMap((item) => {
      const from = item.sourceIds.flatMap((id) => {
        const title = titles.get(id);
        return title === undefined ? [] : [{ id, title }];
      });
      // Everything it came from has been deleted: there is nothing left to suggest it on the strength of.
      if (from.length === 0) return [];
      return [{ ...item.body, id: item.id, sources: from, outOfDate: outOfDate(item.body, body) }];
    });
  }

  async answer(user: User, campaignId: string, itemId: string, a: LoreAnswer): Promise<void> {
    // One answer at a time per campaign: two accepted sections are two read-modify-writes of one page.
    await this.locked(campaignId, async () => {
      const item = await this.deps.lore.getItem(itemId);
      if (!item || item.campaignId !== campaignId) throw new DomainError('not_found');
      if (item.state !== 'waiting') throw new DomainError('conflict', 'that was already answered');
      if (a.answer === 'skip') {
        if (!(await this.deps.lore.settleItem(itemId, 'skipped')))
          throw new DomainError('conflict', 'that was already answered');
        return;
      }
      const apply = await this.prepare(user, campaignId, item, a.pick);
      if (!(await this.deps.lore.settleItem(itemId, 'accepted')))
        throw new DomainError('conflict', 'that was already answered');
      try {
        await apply();
      } catch (error) {
        await this.deps.lore.reopenItem(itemId);
        throw error;
      }
    });
  }

  /** Checks that the card can be accepted now, and returns the write that accepts it. */
  private async prepare(
    user: User,
    campaignId: string,
    item: LoreItemRecord,
    pick: number | undefined,
  ): Promise<() => Promise<unknown>> {
    const { gm } = this.deps;
    const card = item.body;
    if (card.kind === 'notes') {
      const { body } = await gm.get(user, campaignId);
      if (outOfDate(card, body))
        throw new DomainError('conflict', 'you have changed that section since: transmute again');
      return () => gm.save(user, campaignId, writeSection(body, card.section, card.after));
    }
    if (card.kind === 'memory') return () => this.remember(user, campaignId, card);
    if (card.kind === 'contradiction') {
      const chosen = pick === undefined ? undefined : card.options[pick];
      if (!chosen) throw new DomainError('invalid_input', 'pick one of the two');
      const { body } = await gm.get(user, campaignId);
      const before = readSection(body, card.section) ?? '';
      const after = before ? `${before}\n\n${chosen.text}` : chosen.text;
      return () => gm.save(user, campaignId, writeSection(body, card.section, after));
    }
    if (card.kind === 'handout') {
      const { handouts } = this.deps;
      if (!handouts) throw new DomainError('conflict', 'this server cannot keep handouts');
      if (card.body !== null) {
        const text = card.body;
        return () => handouts.createText(user, campaignId, { title: card.title, body: text });
      }
      const source = card.pictureSourceId
        ? await this.deps.lore.getSource(card.pictureSourceId)
        : undefined;
      const bytes =
        source?.campaignId === campaignId && source.mediaId
          ? await this.deps.media?.get(source.mediaId)
          : undefined;
      if (!bytes) throw new DomainError('conflict', 'that picture has been deleted since');
      return () =>
        handouts.createFile(user, campaignId, {
          title: card.title,
          kind: 'image',
          bytes,
          originalName: card.title,
        });
    }
    if (card.kind === 'loot') {
      const { loot } = this.deps;
      if (!loot) throw new DomainError('conflict', 'this server cannot keep loot');
      return () =>
        loot.prepare(user, campaignId, {
          name: card.name,
          description: card.description,
          quantity: card.quantity,
        });
    }
    throw new DomainError('invalid_input', 'this kind of suggestion cannot be accepted yet');
  }

  private async remember(
    user: User,
    campaignId: string,
    card: Extract<LoreItemBody, { kind: 'memory' }>,
  ): Promise<void> {
    const { gm } = this.deps;
    const terms = await gm.listGlossary(user, campaignId);
    const key = card.name.toLowerCase();
    const current =
      terms.find((t) => t.id === card.entryId) ?? terms.find((t) => t.term.toLowerCase() === key);
    const gist = [...card.gist].slice(0, 400).join('');
    if (!current) {
      const made = await gm.addTerm(user, campaignId, {
        term: card.name,
        kind: card.entryKind,
        aliases: card.aliases.slice(0, GLOSSARY_ALIASES_MAX),
      });
      await gm.updateTerm(user, campaignId, made.id, { gist, visibility: 'dm' });
      return;
    }
    const known = new Set([current.term, ...current.aliases].map((n) => n.toLowerCase()));
    const extra = [card.name, ...card.aliases].filter((n) => {
      const k = n.toLowerCase();
      if (known.has(k)) return false;
      known.add(k);
      return true;
    });
    await gm.updateTerm(user, campaignId, current.id, {
      aliases: [...current.aliases, ...extra].slice(0, GLOSSARY_ALIASES_MAX),
      ...(gist ? { gist } : {}),
    });
  }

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
}

function outOfDate(card: LoreItemBody, notes: string): boolean {
  return card.kind === 'notes' && (readSection(notes, card.section) ?? '') !== card.before.trim();
}
