import { WELCOME_NOTE_MAX } from '../../consts/index.js';
import type { User, WhisperCard } from '../../types/index.js';
import { DomainError } from '../errors.js';
import type { Store } from '../store/store.js';
import type { HandoutService } from './handoutService.js';
import { handoutExcerpt } from './handoutExcerpt.js';
import type { Handout, TableStore, WelcomeSend } from './tableStore.js';

/** One welcome whisper, before it is addressed: the DM's note and (when there is one) the handout's card. */
export interface WelcomeLine {
  senderId: string;
  text: string;
  card?: WhisperCard;
}

export interface WelcomeDeps {
  store: Store;
  table: TableStore;
  handouts: HandoutService;
  /** Delivers one whisper to each of `to` (the hub persists and pushes them). */
  send: (campaignId: string, to: string[], line: WelcomeLine) => Promise<void> | void;
  now?: () => number;
}

/** What the welcome screen shows the DM. */
export interface WelcomeState {
  note: string;
  handout: Handout | null;
  /** Current players who are owed nothing more. */
  sentTo: number;
  /** Current players. */
  players: number;
}

/**
 * The welcome whisper. One rule drives it all: each person is sent whatever part of the welcome they are owed (the
 * note they never had, or a handout they have not had), checked when someone joins, when the note is first saved, when a
 * handout is made or replaced, and when the DM asks to send again. The send row is written before the whisper: a crash
 * in between loses one quiet whisper, where the other order risks a duplicate.
 */
export class WelcomeService {
  private readonly now: () => number;

  constructor(private readonly deps: WelcomeDeps) {
    this.now = deps.now ?? Date.now;
  }

  async get(user: User, campaignId: string): Promise<WelcomeState> {
    await this.deps.handouts.requireDm(user, campaignId);
    return this.state(campaignId);
  }

  /** Saves the note, then sends it to every current player who is owed it (a blank note is no note). */
  async saveNote(user: User, campaignId: string, note: string): Promise<WelcomeState> {
    await this.deps.handouts.requireDm(user, campaignId);
    if ([...note].length > WELCOME_NOTE_MAX) {
      throw new DomainError('invalid_input', `the note is at most ${WELCOME_NOTE_MAX} characters`);
    }
    const current = await this.deps.table.getCampaignWelcome(campaignId);
    await this.deps.table.putCampaignWelcome({
      campaignId,
      note: note.trim(),
      handoutId: current?.handoutId ?? null,
      updatedAt: this.now(),
    });
    await this.sendOwed(campaignId);
    return this.state(campaignId);
  }

  /**
   * Makes the welcome handout. With one already there it is a `conflict` unless `replace`, which deletes the old one and
   * makes the new one, so the campaign never has two. Sends the handout to everyone who has not had it (if there is a note).
   */
  async createHandout(
    user: User,
    campaignId: string,
    input: { title: string; text: string; replace?: boolean },
  ): Promise<{ handout: Handout; replaced?: string; sentTo: number; players: number }> {
    await this.deps.handouts.requireDm(user, campaignId);
    const existing = (await this.deps.handouts.list(user, campaignId)).find((h) => h.welcome);
    if (existing && !input.replace) {
      throw new DomainError('conflict', 'this campaign already has a welcome handout');
    }
    if (existing) await this.deps.handouts.delete(user, campaignId, existing.id);
    const handout = await this.deps.handouts.createWelcome(user, campaignId, {
      title: input.title,
      body: input.text,
    });
    const current = await this.deps.table.getCampaignWelcome(campaignId);
    await this.deps.table.putCampaignWelcome({
      campaignId,
      note: current?.note ?? '',
      handoutId: handout.id,
      updatedAt: this.now(),
    });
    await this.sendOwed(campaignId);
    const state = await this.state(campaignId);
    return {
      handout,
      ...(existing ? { replaced: existing.id } : {}),
      sentTo: state.sentTo,
      players: state.players,
    };
  }

  /** Send again: every current player, whatever they have had. */
  async send(user: User, campaignId: string): Promise<{ sentTo: number }> {
    await this.deps.handouts.requireDm(user, campaignId);
    const welcome = await this.deps.table.getCampaignWelcome(campaignId);
    if (!welcome || welcome.note === '') {
      throw new DomainError('invalid_input', 'write the welcome note first');
    }
    const players = await this.players(campaignId);
    await this.deliver(campaignId, players, welcome.note, welcome.handoutId);
    return { sentTo: players.length };
  }

  /** A person has just joined (called after the membership is committed): welcome them if they are owed it. */
  async onJoin(campaignId: string, userId: string): Promise<void> {
    const membership = await this.deps.store.getMembership(campaignId, userId);
    if (membership?.role !== 'player') return;
    await this.sendOwed(campaignId, [userId]);
  }

  private async players(campaignId: string): Promise<string[]> {
    return (await this.deps.store.listMemberships(campaignId))
      .filter((m) => m.role === 'player')
      .map((m) => m.userId);
  }

  private owed(
    welcome: { note: string; handoutId: string | null },
    send: WelcomeSend | undefined,
  ): boolean {
    if (welcome.note === '') return false;
    if (!send || send.noteAt === null) return true;
    return welcome.handoutId !== null && send.handoutId !== welcome.handoutId;
  }

  private async sendOwed(campaignId: string, only?: string[]): Promise<void> {
    const welcome = await this.deps.table.getCampaignWelcome(campaignId);
    if (!welcome || welcome.note === '') return;
    const sends = new Map(
      (await this.deps.table.listWelcomeSends(campaignId)).map((s) => [s.userId, s]),
    );
    const candidates = only ?? (await this.players(campaignId));
    const owed = candidates.filter((id) => this.owed(welcome, sends.get(id)));
    if (owed.length > 0) await this.deliver(campaignId, owed, welcome.note, welcome.handoutId);
  }

  /** Records each send, then whispers: the order matters (see the class comment). */
  private async deliver(
    campaignId: string,
    to: string[],
    note: string,
    handoutId: string | null,
  ): Promise<void> {
    if (to.length === 0) return;
    const dm = (await this.deps.store.listMemberships(campaignId)).find((m) => m.role === 'dm');
    if (!dm) return;
    const handout = handoutId ? await this.deps.table.getHandout(handoutId) : undefined;
    const at = this.now();
    for (const userId of to) {
      await this.deps.table.putWelcomeSend(campaignId, {
        userId,
        noteAt: at,
        handoutId: handout?.id ?? null,
        updatedAt: at,
      });
    }
    const excerpt = handout ? (handoutExcerpt(handout.kind, handout.body) ?? '') : '';
    await this.deps.send(campaignId, to, {
      senderId: dm.userId,
      text: note,
      ...(handout
        ? {
            card: { handoutId: handout.id, title: handout.title, kind: handout.kind, excerpt },
          }
        : {}),
    });
  }

  private async state(campaignId: string): Promise<WelcomeState> {
    const welcome = await this.deps.table.getCampaignWelcome(campaignId);
    const players = await this.players(campaignId);
    const sends = new Map(
      (await this.deps.table.listWelcomeSends(campaignId)).map((s) => [s.userId, s]),
    );
    const view = { note: welcome?.note ?? '', handoutId: welcome?.handoutId ?? null };
    const handout = view.handoutId
      ? ((await this.deps.table.getHandout(view.handoutId)) ?? null)
      : null;
    return {
      note: view.note,
      handout,
      players: players.length,
      sentTo: players.filter((id) => !this.owed(view, sends.get(id)) && sends.has(id)).length,
    };
  }
}
