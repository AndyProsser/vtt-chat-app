import { describePartyChange } from '@vtt-chat-app/shared';

import { DomainError } from '../errors.js';
import type { Store } from '../store/store.js';
import type { AudioRouter } from './audioRouter.js';
import { PartyState, type Party, type PartySnapshot } from './partyState.js';

const EMPTY_SNAPSHOT: PartySnapshot = { parties: [], assignments: {}, split: false, aside: null };

export interface PartyDeps {
  store: Store;
  /** Without a router (no LiveKit) parties are tracked and announced but nothing is enforced. */
  router: AudioRouter | undefined;
  emit: (campaignId: string, type: string, data: unknown) => void;
  log?: (line: string) => void;
  now?: () => number;
  /** How long either person of a private talk may be missing from the voice room before it ends by itself. */
  asideGraceMs?: number;
  /** Writes one line about a group change into the table's chat (kept, so it is still there after a restart or a switch). */
  notice?: (campaignId: string, text: string) => Promise<void>;
}

/**
 * Voice groups for each table: the party model (partyState.ts) plus enforcing it in LiveKit.
 *
 * Enforcement (decided: one room, the DM controls who hears whom): for every listener the server
 * unsubscribes them from the tracks of people they must not hear, and re-subscribes them when the
 * split ends. A track that appears later is auto-subscribed by LiveKit, so a check every couple of
 * seconds while the table is split removes it again. This is **cooperative isolation, not a security
 * boundary**: a tampered client could subscribe itself. All groups are still recorded (Egress records
 * what each person publishes, whoever is listening).
 */
export class PartyService {
  private readonly tables = new Map<string, PartyState>();
  /** Per table: tracks we have unsubscribed each listener from, so changes are applied as a diff. */
  private readonly unsubscribed = new Map<string, Map<string, Set<string>>>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private reconciling = new Map<string, Promise<void>>();
  /** Per table: since when someone in the private talk has been absent from the voice room. */
  private readonly asideGone = new Map<string, number>();

  constructor(private readonly deps: PartyDeps) {}

  private state(campaignId: string): PartyState {
    let s = this.tables.get(campaignId);
    if (!s) {
      s = new PartyState();
      this.tables.set(campaignId, s);
    }
    return s;
  }

  snapshot(campaignId: string) {
    return (
      this.tables.get(campaignId)?.snapshot() ?? {
        parties: [],
        assignments: {},
        split: false,
        aside: null,
      }
    );
  }

  /** What the table was last told, so the next change can be put into words. */
  private readonly told = new Map<string, PartySnapshot>();

  private announce(campaignId: string): Promise<void> {
    const prev = this.told.get(campaignId) ?? EMPTY_SNAPSHOT;
    const next = this.snapshot(campaignId);
    this.told.set(campaignId, next);
    this.deps.emit(campaignId, 'party.state', { campaignId, ...next });
    return this.noteChange(campaignId, prev, next);
  }

  /** Puts a change into words in the chat ("Mira joined Cellar"), so there is a record of it. Never fails the change. */
  private async noteChange(
    campaignId: string,
    prev: PartySnapshot,
    next: PartySnapshot,
  ): Promise<void> {
    if (!this.deps.notice) return;
    try {
      const ids = new Set([
        ...Object.keys(prev.assignments),
        ...Object.keys(next.assignments),
        ...[prev.aside, next.aside].flatMap((a) => (a ? [a.playerId] : [])),
      ]);
      const names = new Map<string, string>();
      for (const id of ids) names.set(id, await this.nameOf(campaignId, id));
      const lines = describePartyChange(prev, next, (id) => names.get(id) ?? 'Someone');
      for (const line of lines) await this.deps.notice(campaignId, line);
    } catch (error) {
      this.deps.log?.(
        `group notice (${campaignId}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** The name the table knows someone by: their character's, else their own. */
  private async nameOf(campaignId: string, userId: string): Promise<string> {
    const membership = await this.deps.store.getMembership(campaignId, userId);
    const character = membership?.activeCharacterId
      ? await this.deps.store.getCharacter(membership.activeCharacterId)
      : undefined;
    return character?.name ?? (await this.deps.store.getUser(userId))?.displayName ?? 'Someone';
  }

  /** Runs `change`, tells the table, and applies it in LiveKit. */
  private async changed(campaignId: string, change: (s: PartyState) => void): Promise<void> {
    change(this.state(campaignId));
    const noted = this.announce(campaignId);
    await this.reconcile(campaignId);
    await noted;
  }

  /** Makes a group, optionally with its first players already in it (one change, one announcement). */
  async create(campaignId: string, name: string, members: string[] = []): Promise<Party> {
    await Promise.all([...new Set(members)].map((id) => this.requireMovable(campaignId, id)));
    let party: Party | undefined;
    await this.changed(campaignId, (s) => {
      party = s.create(name);
      for (const id of new Set(members)) s.move(id, party.id);
    });
    return party as unknown as Party;
  }

  private async requireMovable(campaignId: string, userId: string): Promise<void> {
    const m = await this.deps.store.getMembership(campaignId, userId);
    if (!m) throw new DomainError('invalid_input', 'that person is not in this campaign');
    if (m.role === 'dm')
      throw new DomainError('invalid_input', 'the DM is in every group and cannot be moved');
  }
  rename(campaignId: string, partyId: string, name: string) {
    return this.changed(campaignId, (s) => void s.rename(partyId, name));
  }
  delete(campaignId: string, partyId: string) {
    return this.changed(campaignId, (s) => s.delete(partyId));
  }
  reset(campaignId: string) {
    return this.changed(campaignId, (s) => s.reset());
  }

  /** Puts a player in a party (or back at the main table). Only players can be moved: the DM is in every group. */
  async move(campaignId: string, userId: string, partyId: string | null): Promise<void> {
    await this.requireMovable(campaignId, userId);
    await this.changed(campaignId, (s) => s.move(userId, partyId));
  }

  /** The DM takes a player aside (voice only the two of them hear), or `null` ends it. DM-only; the hub checks. */
  async aside(campaignId: string, dmId: string, playerId: string | null): Promise<void> {
    if (playerId !== null) {
      await this.requireMovable(campaignId, playerId);
      const startedAt = (this.deps.now ?? Date.now)();
      await this.changed(campaignId, (s) => s.startAside(dmId, playerId, startedAt));
    } else {
      await this.changed(campaignId, (s) => s.endAside());
    }
  }

  /** Someone went offline: an aside with them can no longer work, so it ends (otherwise the other person hears nothing). */
  async userOffline(campaignId: string, userId: string): Promise<void> {
    const aside = this.tables.get(campaignId)?.aside;
    if (!aside || (aside.dmId !== userId && aside.playerId !== userId)) return;
    await this.changed(campaignId, (s) => s.endAside());
  }

  /** A player left the campaign: take them out of any party. */
  async forget(campaignId: string, userId: string): Promise<void> {
    const s = this.tables.get(campaignId);
    if (!s) return;
    s.forget(userId);
    const noted = this.announce(campaignId);
    await this.reconcile(campaignId);
    await noted;
  }

  /** Applies the current groups to LiveKit. Calls for one table run one at a time. */
  reconcile(campaignId: string): Promise<void> {
    const previous = this.reconciling.get(campaignId) ?? Promise.resolve();
    const next = previous
      .then(() => this.apply(campaignId))
      .catch((error: unknown) => {
        this.deps.log?.(
          `party enforcement (${campaignId}): ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    this.reconciling.set(campaignId, next);
    return next;
  }

  private async apply(campaignId: string): Promise<void> {
    const { router, store } = this.deps;
    const state = this.tables.get(campaignId);
    const applied = this.unsubscribed.get(campaignId);
    if (!router || !state || (!state.restricted && !applied)) return;

    const dmIds = new Set(
      (await store.listMemberships(campaignId)).filter((m) => m.role === 'dm').map((m) => m.userId),
    );
    const people = await router.participants(campaignId);
    // A private talk silences both people for everyone else, so if one of them drops out of the voice room (a crashed app)
    // it ends by itself after a short grace, rather than leave the other with nobody to hear.
    const talk = state.aside;
    if (talk) {
      const here = new Set(people.map((p) => p.identity));
      if (here.has(talk.dmId) && here.has(talk.playerId)) this.asideGone.delete(campaignId);
      else {
        const now = (this.deps.now ?? Date.now)();
        const since = this.asideGone.get(campaignId) ?? now;
        this.asideGone.set(campaignId, since);
        if (now - since >= (this.deps.asideGraceMs ?? 20_000)) {
          this.asideGone.delete(campaignId);
          state.endAside();
          void this.announce(campaignId);
          this.deps.log?.(`private talk ended: ${campaignId} lost someone from the voice room`);
        }
      }
    } else this.asideGone.delete(campaignId);
    const owner = new Map<string, string>(); // track sid → who publishes it
    for (const p of people) for (const sid of p.audioTrackSids) owner.set(sid, p.identity);
    // The DM's soundboard track is not a voice: during a private talk the running scene carries on for the table, and only the
    // player taken aside does not hear it (the DM, who is in the talk, already hears their own).
    // Only the DM in the talk is trusted to publish it: a track's name is the publisher's to choose, so anyone else's "soundboard"
    // is cut like a voice.
    const soundboard = new Set(
      people.filter((p) => p.identity === talk?.dmId).flatMap((p) => p.soundboardTrackSids ?? []),
    );

    const nextApplied = new Map<string, Set<string>>();
    for (const listener of people) {
      const before = applied?.get(listener.identity) ?? new Set<string>();
      const mustNotHear = new Set<string>();
      if (state.restricted) {
        for (const [sid, speaker] of owner) {
          if (speaker === listener.identity) continue;
          const cut =
            talk && soundboard.has(sid)
              ? listener.identity === talk.playerId
              : !state.hears(listener.identity, speaker, dmIds);
          if (cut) mustNotHear.add(sid);
        }
      }
      const toUnsubscribe = [...mustNotHear].filter((sid) => !before.has(sid));
      // Re-subscribe what we had cut off and may now be heard again (and only tracks that still exist).
      const toSubscribe = [...before].filter((sid) => !mustNotHear.has(sid) && owner.has(sid));
      if (toUnsubscribe.length > 0)
        await router.setSubscription(campaignId, listener.identity, toUnsubscribe, false);
      if (toSubscribe.length > 0)
        await router.setSubscription(campaignId, listener.identity, toSubscribe, true);
      if (mustNotHear.size > 0) nextApplied.set(listener.identity, mustNotHear);
    }
    if (nextApplied.size === 0 && !state.restricted) this.unsubscribed.delete(campaignId);
    else this.unsubscribed.set(campaignId, nextApplied);
  }

  /** While a table is split, re-check every few seconds so a newly published track is cut off again. */
  startTicking(intervalMs = 2000): void {
    this.timer ??= setInterval(() => {
      for (const [campaignId, s] of this.tables) if (s.restricted) void this.reconcile(campaignId);
    }, intervalMs);
    this.timer.unref();
  }

  /** Nobody is connected to this table any more: forget its groups. */
  forgetTable(campaignId: string): void {
    this.tables.delete(campaignId);
    this.unsubscribed.delete(campaignId);
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
