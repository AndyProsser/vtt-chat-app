import type { ConnectionLog } from './connectionLog.js';
import type { LoreStateEvent, BridgeStateEvent, TimerDm, TimerPublic } from '@vtt-chat-app/shared';
import { randomUUID } from 'node:crypto';

import {
  isChatKind,
  isChatLanguageKey,
  PROTOCOL_VERSION as APP_PROTOCOL,
  processingLocation,
  type ChatKind,
  type ProcessingLocation,
  HANGUP_WARNING_SECONDS,
} from '@vtt-chat-app/shared';

import { CHAT_RETENTION_MESSAGES, SNAPSHOT_CHAT_LINES } from '../../consts/index.js';
import type { ChatMessage, Session, User, WhisperCard } from '../../types/index.js';
import type { AccountService } from '../auth/accountService.js';
import { DomainError } from '../errors.js';
import { RateLimiter } from '../http/rateLimit.js';
import { serverVersion } from '../version.js';
import type { Store } from '../store/store.js';
import type { RecallLive } from '../recall/liveIndex.js';
import { frameFeature } from '../usage/features.js';
import { PresenceTracker } from './presence.js';
import {
  parseClientFrame,
  serverFrame,
  clientData,
  type ClientData,
  type ClientFrame,
  type ClientType,
} from './protocol.js';
import { MemoryAckStore, type AckStore } from '../recording/ackStore.js';
import { SoundboardRuntime } from '../soundboard/runtime.js';
import { npcEventFor, npcMessageFor } from '../chat/npcView.js';
import type { PartyService } from '../parties/partyService.js';
import type { ScheduleStore } from '../schedule/scheduleStore.js';
import { notificationView } from '../schedule/relay.js';
import { handoutExcerpt } from '../table/handoutExcerpt.js';
import type { SoundStore } from '../soundboard/soundStore.js';
import { recordingDue } from '../recording/recordingDue.js';
import { RecordingState, type RecordingChange } from '../recording/recordingState.js';
import type { BufferedEvent, ReplayBuffer } from './replayBuffer.js';

/** What the hub needs from a socket. The `ws` adapter and the tests each implement it. */
export interface Connection {
  readonly id: string;
  send(data: string): void;
  close(code: number, reason: string): void;
  /**
   * A session token the transport already holds (the browser's session cookie, read at the upgrade).
   * When set, the hub signs the connection in itself and the client sends no `auth` frame.
   */
  readonly credential?: string;
}

/** Close codes (4000–4999 is the application range). */
/** How long the DM ids for link stats are kept (see `Hub.statsAudience`). */
const STATS_AUDIENCE_MS = 30_000;

export const CloseCode = {
  BadRequest: 4400,
  Unauthorized: 4401,
  AuthTimeout: 4408,
  TooManyErrors: 4429,
} as const;

export interface HubOptions {
  store: Store;
  accounts: AccountService;
  replay: ReplayBuffer;
  /** Recall's live writes (0.8.0): table chat becomes findable at once. */
  liveIndex?: RecallLive;
  /** Usage counters (0.8.2): told of each accepted frame that is a use of a feature. Never waited on. */
  usage?: { hit(feature: string, who: { campaignId: string; userId: string }): Promise<void> };
  /** Connection diagnostics (0.9.x): told of link samples and of people coming and going. Never waited on. */
  connections?: Pick<ConnectionLog, 'sample' | 'event'>;
  /** Recall's state for the DM's snapshot and its live event, and the model warm-up on a DM's arrival (row 3). */
  recall?: {
    state(campaignId: string): Promise<'off' | 'learning' | 'ready'>;
    warmUp(campaignId: string): Promise<void>;
  };
  /** Lore Import's state, looked at while a build runs or a source is being read and the DM is connected (0.9.1). */
  lore?: {
    state(campaignId: string): Promise<LoreWatchState>;
  };
  /** How often to look (default 5 s; tests shorten it). */
  lorePollMs?: number;
  /** How often to look again while a connected DM's Recall is still learning (default 30 s; tests shorten it). */
  recallPollMs?: number;
  presence?: PresenceTracker;
  /** Whether each campaign is recording. Shared with the REST layer, which changes it. */
  recording?: RecordingState;
  /** Who has heard the recording-start cue. */
  acks?: AckStore;
  /** Told after every recording change and every acknowledgement (the audio capture follows these). */
  onRecordingChange?: (change: RecordingChange) => void;
  /** Saves a recording change before it is announced, also the ones the rules make by themselves (2026-12-12). */
  persistRecording?: (change: RecordingChange) => Promise<void>;
  onRecordingAck?: (campaignId: string, recordingId: string, userId: string) => void;
  /** Told about every soundboard frame sent to a table, for the recording's timeline. */
  onTableEvent?: (
    campaignId: string,
    type: string,
    data: unknown,
    only?: ReadonlySet<string>,
  ) => void;
  /** Told about every loot change (drop, claim, removal), for the recording's timeline. */
  onLoot?: (
    campaignId: string,
    event: 'dropped' | 'claimed' | 'removed',
    item: Parameters<Hub['announceLoot']>[1],
  ) => void;
  /**
   * How long (ms) a recording tolerates the DM being away before players may step in, and nobody being
   * connected before it stops by itself. Default 30 s (RECORDING_GRACE_SECONDS).
   */
  recordingGraceMs?: number;
  /**
   * How many finished sessions at this table this person has not read, for the snapshot. Omit it and the
   * snapshot carries no count (an app then shows none).
   */
  unreadSessions?: (campaignId: string, userId: string) => Promise<number>;
  /** Handouts a player can see and has not read (protocol 7). Never asked for the DM, who keeps no read state. */
  unreadHandouts?: (campaignId: string, userId: string) => Promise<number>;
  /** Told about every line typed into the public chat (never a whisper), for a recording's transcript. */
  onPublicChat?: (
    campaignId: string,
    line: { senderId: string; senderName: string; text: string; at: number; kind: ChatKind },
  ) => void;
  /** The DM's sound library, to play from. Omit and the soundboard frames are refused. */
  sounds?: SoundStore;
  /** Stored notifications, delivered in the snapshot on connect. */
  schedule?: ScheduleStore;
  /** Voice groups. Omit and the party frames are refused. */
  parties?: PartyService;
  /** Called when someone who was subscribed to a campaign turns out no longer to be a member. */
  onMemberRemoved?: (campaignId: string, userId: string) => void;
  /** Reported in an `update_required` error. Default: the server's own release version. */
  serverVersion?: string;
  now?: () => number;
  /** Drop a connection that hasn't authenticated within this long. */
  authTimeoutMs?: number;
  /** Malformed frames tolerated per connection before it is dropped. */
  maxBadFrames?: number;
}

interface LoreWatchState {
  build: { status: string; done: number; total: number } | null;
  /** A source is still being turned into text. */
  reading: boolean;
  waiting: number;
}

const loreActive = (s: LoreWatchState): boolean =>
  s.reading || s.build?.status === 'queued' || s.build?.status === 'running';

interface ConnState {
  conn: Connection;
  auth: { user: User; session: Session; token: string } | null;
  campaigns: Set<string>;
  authTimer: ReturnType<typeof setTimeout> | null;
  badFrames: number;
  chatLimiter: RateLimiter;
  /** Frames from one connection are handled strictly in order. */
  queue: Promise<void>;
}

/**
 * The realtime core: authenticates sockets, subscribes them to campaigns, tracks presence, relays
 * live events, and serves replays/snapshots. Transport-agnostic — it never touches a real socket,
 * which keeps every rule here testable without a network.
 *
 * Division of labour (SYNC-PROTOCOL.md): frequent, live things (speaking, typing, mute, stats,
 * chat) come in here over the WebSocket; rare, heavy things stay on REST.
 */
export class Hub {
  readonly presence: PresenceTracker;
  readonly recording: RecordingState;
  /** See `refreshProcessing`. */
  private processing: ProcessingLocation = 'local';
  private readonly acks: AckStore;
  private readonly soundboard: SoundboardRuntime | undefined;
  private readonly soundLimiter = new RateLimiter(30, 10_000);
  private readonly connections = new Map<string, ConnState>();
  private readonly now: () => number;
  private readonly authTimeoutMs: number;
  private readonly maxBadFrames: number;
  private readonly graceMs: number;
  private readonly startedAt: number;
  /** When each person last had no connection to a campaign (`campaign:user`), for "how long has the DM been away". */
  private readonly lastOnline = new Map<string, number>();
  /** The DM ids for link stats, per campaign, briefly (see `statsAudience`). */
  private readonly dmCache = new Map<string, { ids: Set<string>; until: number }>();
  private readonly emptyTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** When anyone at a table last started or stopped speaking, for the quiet rules. */
  private readonly lastSpoke = new Map<string, number>();
  /** When each campaign's End Session countdown runs out, so a reconnecting app can be told the time left. */
  private readonly ending = new Map<string, number>();

  constructor(private readonly options: HubOptions) {
    this.presence = options.presence ?? new PresenceTracker();
    this.recording = options.recording ?? new RecordingState();
    this.acks = options.acks ?? new MemoryAckStore({ now: options.now ?? Date.now });
    this.soundboard = options.sounds
      ? new SoundboardRuntime({
          sounds: options.sounds,
          now: options.now ?? Date.now,
          events: {
            emit: (campaignId, type, data, only) => {
              options.onTableEvent?.(campaignId, type, data, only);
              this.broadcast(
                campaignId,
                type,
                data,
                only ? { only: (s) => s.auth !== null && only.has(s.auth.user.id) } : {},
              );
            },
          },
        })
      : undefined;
    this.now = options.now ?? Date.now;
    this.authTimeoutMs = options.authTimeoutMs ?? 5_000;
    this.maxBadFrames = options.maxBadFrames ?? 20;
    this.graceMs = options.recordingGraceMs ?? 30_000;
    this.startedAt = this.now();
    // Nobody is in voice when the server starts: a count left over from a crash would hold local indexing back for good.
    this.mirrorVoiceCount();
  }

  /** Registers a new socket. It must authenticate before the timeout or it is dropped. */
  accept(conn: Connection): void {
    const state: ConnState = {
      conn,
      auth: null,
      campaigns: new Set(),
      authTimer: null,
      badFrames: 0,
      chatLimiter: new RateLimiter(10, 10_000, this.now),
      queue: Promise.resolve(),
    };
    state.authTimer = setTimeout(() => {
      if (!state.auth) conn.close(CloseCode.AuthTimeout, 'authentication timed out');
    }, this.authTimeoutMs);
    this.connections.set(conn.id, state);
    if (conn.credential) {
      state.queue = state.queue
        .then(() => this.authenticate(state, conn.credential as string, undefined))
        .catch((error: unknown) => console.error('[realtime] unhandled error', error));
    }
  }

  /** Feeds one text frame from a socket. Resolves once it has been handled. */
  receive(connectionId: string, raw: string): Promise<void> {
    const state = this.connections.get(connectionId);
    if (!state) return Promise.resolve();
    // Chain, don't run concurrently: two quick frames must be applied in the order sent.
    state.queue = state.queue
      .then(() => this.handle(state, raw))
      .catch((error: unknown) => {
        console.error('[realtime] unhandled error', error);
      });
    return state.queue;
  }

  /** Call when a socket has closed, for any reason. */
  closed(connectionId: string): void {
    const state = this.connections.get(connectionId);
    if (!state) return;
    if (state.authTimer) clearTimeout(state.authTimer);
    this.connections.delete(connectionId);
    if (!state.auth) return;
    for (const campaignId of state.campaigns) {
      this.leave(state, campaignId);
    }
  }

  /**
   * Whether a session token is still good, without signing a socket in. The WebSocket upgrade asks this so a
   * browser holding a dead cookie is refused with a 401 at once instead of connecting, being told, and retrying.
   */
  async credentialValid(token: string): Promise<boolean> {
    try {
      await this.options.accounts.authenticate(token, { ping: false });
      return true;
    } catch (error) {
      if (error instanceof DomainError) return false;
      throw error;
    }
  }

  /** Remote sign-out: drop every live connection that belongs to this session. */
  revokeSession(sessionId: string): void {
    for (const state of [...this.connections.values()]) {
      if (state.auth?.session.id === sessionId) this.drop(state, 'session revoked');
    }
  }

  /**
   * Re-checks every authenticated connection against the account service, which drops any whose
   * session was revoked or aged out. Doubles as the "ping": a connection that is open counts as the
   * device being seen, so a player who leaves the app running stays signed in.
   */
  async recheckSessions(): Promise<void> {
    // One failed check (the database blinked) skips only that connection, not everyone after it (second review);
    // the first such error is passed on once every connection has been looked at.
    let failure: unknown;
    for (const state of [...this.connections.values()]) {
      if (!state.auth) continue;
      try {
        await this.options.accounts.authenticate(state.auth.token, { ping: true });
      } catch (error) {
        if (error instanceof DomainError) this.drop(state, 'session revoked');
        else failure ??= error;
      }
    }
    if (failure !== undefined) throw failure;
  }

  /**
   * Tells everyone in the campaign the recording changed (STARTED / PAUSED / RESUMED / STOPPED).
   * Every client plays its own local cue in response; the server never plays audio.
   */
  announceRecording(change: RecordingChange): void {
    this.options.onRecordingChange?.(change);
    if (change.event === 'STARTED') {
      this.ending.delete(change.campaignId);
      void this.tellElsewhere(change.campaignId, 'recording').catch(() => undefined);
    }
    if (change.event === 'STOPPED') this.clearEffects(change.campaignId);
    this.broadcast(change.campaignId, 'recording.status', {
      campaignId: change.campaignId,
      recordingId: change.recordingId,
      status: change.event,
      startedAt: change.startedAt,
      processing: this.processing,
    });
  }

  /**
   * The session is over once its recording stops: the DM's scenes and sounds end, and a split table or private talk
   * comes back together for the after-game chat (0.8.1). A DM's mute is left alone: nothing here opens a microphone.
   */
  private clearEffects(campaignId: string): void {
    this.soundboard?.stopAll(campaignId);
    const parties = this.options.parties;
    const now = parties?.snapshot(campaignId);
    if (parties && now && (now.split || now.aside))
      void parties
        .reset(campaignId)
        .catch((error: unknown) => console.error('[realtime] could not reunite the table', error));
  }

  /** Pauses or stops recordings nobody is tending (silent, left paused, or open far too long). Run on a timer. */
  async enforceRecordingRules(): Promise<void> {
    if (this.recording.open().length === 0) return;
    const rules = (await this.options.store.getSettings()).table;
    await this.refreshProcessing();
    // Read again after the awaits: a DM may have paused or stopped meanwhile.
    for (const [campaignId, timing] of this.recording.open()) {
      const speaking = this.presence.snapshot(campaignId).some((p) => p.online && p.speaking);
      const due = recordingDue(
        timing,
        { speaking, lastSpokeAt: this.lastSpoke.get(campaignId) ?? 0 },
        rules,
        this.now(),
      );
      if (!due) continue;
      let change: RecordingChange;
      try {
        change = await this.recording.change(campaignId, due.action, this.options.persistRecording);
      } catch (error) {
        // Not saved, so not made: the rule fires again on the next check.
        console.error(`[recording] ${campaignId}: could not ${due.action} by itself`, error);
        continue;
      }
      console.warn(`[recording] ${campaignId}: ${change.event} by itself (${due.reason})`);
      this.announceRecording(change);
      const dms = await this.dmUserIds(campaignId);
      this.broadcast(
        campaignId,
        'recording.auto',
        { campaignId, event: change.event, reason: due.reason },
        { only: (s) => s.auth !== null && dms.has(s.auth.user.id) },
      );
    }
  }

  /** The DM ends the session: every other app counts its player down to Offline. Refused while a recording is open. */
  private async hangUpTable(state: ConnState, data: ClientData<'table.hangup'>): Promise<void> {
    const auth = state.auth;
    const { campaignId } = data;
    if (!auth || !this.subscribed(state, campaignId)) return;
    const membership = await this.options.store.getMembership(campaignId, auth.user.id);
    if (membership?.role !== 'dm') {
      this.send(state, 'error', {
        code: 'forbidden',
        message: 'only the DM can end the session',
      });
      return;
    }
    if (this.recording.current(campaignId)) {
      this.send(state, 'error', { code: 'conflict', message: 'stop the recording first' });
      return;
    }
    this.ending.set(campaignId, this.now() + HANGUP_WARNING_SECONDS * 1000);
    // Not buffered for replay: a late joiner must not be hung up by an old request.
    this.broadcast(campaignId, 'table.hangup', { campaignId, seconds: HANGUP_WARNING_SECONDS });
  }

  /**
   * Where a recording's content is processed (`local` or `offsite`), read from the operator's AI settings. Sent with
   * every recording change and state so each app can say it plainly (CLAUDE.md §8.4). Cached, because
   * `announceRecording` is synchronous; refreshed on every join and before every recording change.
   */
  async refreshProcessing(): Promise<void> {
    try {
      this.processing = processingLocation((await this.options.store.getSettings()).ai);
    } catch (error) {
      // Cannot read the setting: say "offsite", never claim a privacy we cannot vouch for.
      console.error('[backend] could not read the AI settings for the recording notice', error);
      this.processing = 'offsite';
    }
  }

  /** A handout was just shown: tell exactly the people who may now see it (the DM's own sockets included). */
  announceHandoutShown(
    campaignId: string,
    handout: {
      id: string;
      title: string;
      kind: string;
      body?: string | null;
      mediaIds?: string[];
    },
    audience: { everyone: boolean; userIds: string[] },
    dmIds: string[],
  ): void {
    const allowed = new Set([...audience.userIds, ...dmIds]);
    this.broadcast(
      campaignId,
      'handout.shown',
      {
        campaignId,
        handoutId: handout.id,
        title: handout.title,
        kind: handout.kind,
        excerpt: handoutExcerpt(handout.kind, handout.body),
        fileCount: handout.mediaIds?.length ?? 0,
        // Whole party, or only chosen players: so the chat card can say which (an additive field; an older app ignores it).
        audience: audience.everyone ? 'all' : 'some',
      },
      audience.everyone ? {} : { only: (s) => s.auth !== null && allowed.has(s.auth.user.id) },
    );
  }

  /**
   * A handout that some people can see was edited: tell exactly those people (and the DMs) to read it again.
   * Only the fact travels; the REST read returns what each viewer may see.
   */
  announceHandoutChanged(
    campaignId: string,
    handout: { id: string; visibility: string; recipients: string[] },
    dmIds: string[],
  ): void {
    const allowed = new Set([...handout.recipients, ...dmIds]);
    this.broadcast(
      campaignId,
      'handout.changed',
      { campaignId, handoutId: handout.id },
      handout.visibility === 'all'
        ? {}
        : { only: (s) => s.auth !== null && allowed.has(s.auth.user.id) },
    );
  }

  /** Loot changed on the table: everyone sees drops, claims (with who) and removals as they happen. */
  announceLoot(
    event: 'dropped' | 'claimed' | 'removed',
    item: {
      id: string;
      campaignId: string;
      name: string;
      description?: string;
      quantity: number;
      claimedBy: string | null;
      kind: 'item' | 'coin';
      itemType: string;
      rarity: string | null;
      claimedFor: 'self' | 'party' | 'split' | 'assigned' | null;
      split: { shares: { userId: string; amount: number }[]; remainder: number } | null;
    },
  ): void {
    this.options.onLoot?.(item.campaignId, event, item);
    this.broadcast(item.campaignId, `loot.${event}`, {
      campaignId: item.campaignId,
      itemId: item.id,
      name: item.name,
      // The start of the description, for the chat card's expanded view.
      ...(item.description ? { description: item.description.slice(0, 500) } : {}),
      quantity: item.quantity,
      kind: item.kind,
      itemType: item.itemType,
      rarity: item.rarity,
      ...(event === 'claimed'
        ? { claimedBy: item.claimedBy, claimedFor: item.claimedFor, split: item.split }
        : {}),
    });
  }

  /**
   * The DM posted an item that is still on the table into chat again. Same card as a drop, so every client shows
   * it as a new line, and removes the card it had (the card moves; one item is never shown twice). It does not go to
   * the recording's timeline (nothing happened to the item).
   */
  announceLootRedropped(item: Parameters<Hub['announceLoot']>[1]): void {
    this.broadcast(item.campaignId, 'loot.redropped', {
      campaignId: item.campaignId,
      itemId: item.id,
      name: item.name,
      ...(item.description ? { description: item.description.slice(0, 500) } : {}),
      quantity: item.quantity,
      kind: item.kind,
      itemType: item.itemType,
      rarity: item.rarity,
    });
  }

  /**
   * A player's "added to my sheet" flag changed. Told only to the people who may see it (the player, or every
   * player for the party stash), never to the DM, so the flags stay the players' own.
   */
  announceLootConfirmed(
    campaignId: string,
    itemId: string,
    confirmed: boolean,
    userIds: readonly string[],
  ): void {
    const allowed = new Set(userIds);
    this.broadcast(
      campaignId,
      'loot.confirmed',
      { campaignId, itemId, confirmed },
      { only: (s) => s.auth !== null && allowed.has(s.auth.user.id) },
    );
  }

  /** A handout was hidden or deleted: every client drops it (an unknown id is ignored). */
  announceHandoutRemoved(campaignId: string, handoutId: string): void {
    this.broadcast(campaignId, 'handout.removed', { campaignId, handoutId });
  }

  /** Sends a frame to everyone connected to a campaign (for services that live outside the hub). */
  broadcastToCampaign(campaignId: string, type: string, data: unknown): void {
    this.broadcast(campaignId, type, data);
  }

  /**
   * Tells members who are connected but viewing a different table that something happened here (protocol 5), so
   * their app can show a count or a dot. The frame is only `{ campaignId, kind }`: no text, no sender, no id.
   * `except` leaves one person out entirely (the sender, on every device); `only` limits it to one person.
   */
  private async tellElsewhere(
    campaignId: string,
    kind: 'chat' | 'whisper' | 'recording',
    who: { except?: string; only?: string } = {},
  ): Promise<void> {
    const members = new Set(
      (await this.options.store.listMemberships(campaignId)).map((m) => m.userId),
    );
    for (const state of this.connections.values()) {
      const id = state.auth?.user.id;
      if (!id || !members.has(id) || state.campaigns.has(campaignId)) continue;
      if (who.except === id || (who.only !== undefined && who.only !== id)) continue;
      this.send(state, 'table.activity', { campaignId, kind });
    }
  }

  /** Sends one frame to every live socket of a person (all their devices), whatever campaign it is about. */
  sendToUser(userId: string, type: string, data: unknown): void {
    for (const state of this.connections.values()) {
      if (state.auth?.user.id === userId) this.send(state, type, data);
    }
  }

  /**
   * Tells a campaign's connected members that its name, description or Public/Private setting changed, so
   * each client re-reads the campaign list. The frame carries no content: the REST read is the source of
   * truth and is what enforces who may see what.
   */
  announceCampaignUpdated(campaignId: string): void {
    this.broadcast(campaignId, 'campaign.updated', { campaignId });
  }

  /** Tells a campaign's subscribers that roles/characters changed (e.g. after a DM swap). */
  async announceRosterChanged(campaignId: string): Promise<void> {
    this.dmCache.delete(campaignId); // a DM swap or a new member: the link stats audience is read afresh
    this.broadcast(campaignId, 'roster.changed', { campaignId });
    // And the roster itself, so a changed character or role shows up without a reconnect. Each
    // viewer gets their own view (link stats are the DM's alone).
    // One read of the memberships, users and characters serves both views (it used to be four passes, each reading
    // every member one at a time: 24/7 review, 2026-12-12).
    const memberships = await this.options.store.listMemberships(campaignId);
    const dmIds = new Set(memberships.filter((m) => m.role === 'dm').map((m) => m.userId));
    const memberIds = new Set(memberships.map((m) => m.userId));
    const forDm = await this.rosterMembers(campaignId, true, memberships);
    const forPlayers = withoutStats(forDm);
    for (const state of [...this.connections.values()]) {
      if (!state.auth || !state.campaigns.has(campaignId)) continue;
      // Someone who left (or was removed) must stop hearing the table at once, not at their next
      // reconnect: a live subscription is not a membership.
      if (!memberIds.has(state.auth.user.id)) {
        this.leave(state, campaignId);
        this.options.onMemberRemoved?.(campaignId, state.auth.user.id);
        continue;
      }
      const isDm = dmIds.has(state.auth.user.id);
      this.send(state, 'roster.update', {
        campaignId,
        members: isDm ? forDm : forPlayers,
      });
    }
  }

  close(): void {
    for (const watch of this.loreWatches.values()) clearInterval(watch.timer);
    this.loreWatches.clear();
    for (const watch of this.recallWatches.values()) clearInterval(watch.timer);
    this.recallWatches.clear();
    for (const timer of this.emptyTimers.values()) clearTimeout(timer);
    this.emptyTimers.clear();
    this.soundboard?.close();
    for (const state of this.connections.values()) {
      if (state.authTimer) clearTimeout(state.authTimer);
    }
    this.connections.clear();
  }

  // ---- frame handling ----

  private async handle(state: ConnState, raw: string): Promise<void> {
    const parsed = parseClientFrame(raw);
    if (!parsed.ok) {
      this.send(state, 'error', { code: parsed.code, message: parsed.message });
      if (parsed.code === 'unsupported_version') {
        state.conn.close(CloseCode.BadRequest, 'unsupported protocol version');
      } else if (++state.badFrames > this.maxBadFrames) {
        state.conn.close(CloseCode.TooManyErrors, 'too many invalid frames');
      }
      return;
    }

    const { frame } = parsed;
    if (!state.auth) {
      if (frame.type !== 'auth') {
        this.send(state, 'error', { code: 'unauthorized', message: 'authenticate first' });
        state.conn.close(CloseCode.Unauthorized, 'not authenticated');
        return;
      }
      const auth = frame.data as ClientData<'auth'>;
      // The desktop app announces its protocol; a mismatch is a final "update the app", not a retry.
      if (auth.protocol !== undefined && auth.protocol !== APP_PROTOCOL) {
        this.send(state, 'error', {
          code: 'update_required',
          message: 'This server and your app speak different versions. Update the app to continue.',
          serverVersion: this.options.serverVersion ?? serverVersion(),
          serverProtocol: APP_PROTOCOL,
          clientProtocol: String(auth.protocol),
        });
        state.conn.close(CloseCode.BadRequest, 'update required');
        return;
      }
      await this.authenticate(state, auth.token, frame.id);
      return;
    }

    const used = frameFeature(frame.type, frame.data);
    if (used !== null && this.options.usage) {
      const campaignId = (frame.data as { campaignId?: unknown } | null)?.campaignId;
      // Only a table this connection has joined: nobody can add to another table's counts.
      if (typeof campaignId === 'string' && state.campaigns.has(campaignId))
        void this.options.usage.hit(used, { campaignId, userId: state.auth.user.id });
    }

    switch (frame.type) {
      case 'auth':
        this.send(state, 'error', { code: 'already_authenticated', message: 'already signed in' });
        return;
      case 'resume':
        await this.resume(state, frame.data as ClientData<'resume'>);
        return;
      case 'audio.state':
        this.audioState(state, frame.data as ClientData<'audio.state'>);
        return;
      case 'speaking.set':
        this.speaking(state, frame.data as ClientData<'speaking.set'>);
        return;
      case 'stats.report':
        await this.stats(state, frame.data as ClientData<'stats.report'>);
        return;
      case 'chat.message':
        await this.chat(state, frame.data as ClientData<'chat.message'>);
        return;
      case 'table.hangup':
        await this.hangUpTable(state, frame.data as ClientData<'table.hangup'>);
        return;
      case 'recording.ack':
        await this.recordingAck(state, frame.data as ClientData<'recording.ack'>);
        return;
      case 'sound.play':
      case 'sound.stop':
      case 'scene.start':
      case 'scene.stop':
      case 'sound.volume':
        await this.soundFrame(state, frame.type, frame.data);
        return;
      case 'party.create':
      case 'party.rename':
      case 'party.delete':
      case 'party.move':
      case 'party.reset':
      case 'party.aside':
        await this.partyFrame(state, frame.type, frame.data);
        return;
      case 'player.mute':
        await this.muteRequest(state, frame.data as ClientData<'player.mute'>);
        return;
    }
  }

  private async authenticate(
    state: ConnState,
    token: string,
    frameId: ClientFrame['id'] | undefined,
  ): Promise<void> {
    try {
      const { user, session } = await this.options.accounts.authenticate(token, { ping: true });
      if (state.authTimer) clearTimeout(state.authTimer);
      state.authTimer = null;
      state.auth = { user, session, token };
      this.send(
        state,
        'auth.ok',
        { userId: user.id },
        frameId === undefined ? {} : { id: frameId },
      );
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      this.send(state, 'auth.revoked', { code: error.code });
      state.conn.close(CloseCode.Unauthorized, 'authentication failed');
    }
  }

  private async resume(state: ConnState, data: ClientData<'resume'>): Promise<void> {
    const auth = state.auth;
    if (!auth) return;
    const { campaignId, lastSeq, epoch } = data;

    const membership = await this.options.store.getMembership(campaignId, auth.user.id);
    if (!membership) {
      this.send(state, 'error', { code: 'forbidden', message: 'not a member of this campaign' });
      return;
    }

    this.cancelAutoStop(campaignId);
    if (membership.role === 'dm') queueMicrotask(() => this.watchLore(campaignId));
    const newlyOnline = !state.campaigns.has(campaignId)
      ? this.presence.connect(
          campaignId,
          auth.user.id,
          state.conn.id,
          state.conn.credential ? 'web' : 'app',
        )
      : false;
    state.campaigns.add(campaignId);
    if (newlyOnline) this.options.connections?.event(campaignId, auth.user.id, 'online');
    this.mirrorOnlineCount();

    const missed =
      lastSeq === undefined
        ? undefined
        : await this.options.replay.since(campaignId, lastSeq, epoch);
    if (missed) {
      const viewerIsDm = (await this.dmUserIds(campaignId)).has(auth.user.id);
      for (const event of missed) this.sendEvent(state, campaignId, event, viewerIsDm);
      this.send(state, 'resumed', {
        campaignId,
        epoch: await this.options.replay.epoch(campaignId),
        seq: await this.options.replay.latestSeq(campaignId),
        replayed: missed.length,
      });
      // Whispers are not in the shared stream, so a replay cannot carry them; send this viewer's own.
      this.send(state, 'chat.whispers', {
        campaignId,
        whispers: await this.recentWhispers(campaignId, auth.user.id),
      });
    } else {
      this.send(
        state,
        'snapshot',
        await this.snapshot(campaignId, membership.role === 'dm', auth.user.id),
      );
    }

    // Who is in which voice group, so a joiner or a reconnect shows the same table.
    if (this.options.parties) {
      this.send(state, 'party.state', { campaignId, ...this.options.parties.snapshot(campaignId) });
    }

    // What is playing now (loops, the scene, volumes), so a late joiner or a reconnect catches up.
    if (this.soundboard) {
      this.send(state, 'sound.state', {
        campaignId,
        ...this.soundboard.snapshot(campaignId, auth.user.id),
      });
    }

    // Always follows the snapshot or the replay, so a client that rejoined mid-recording learns the
    // current state either way — a replay doesn't carry recording changes it missed.
    this.send(state, 'recording.state', {
      campaignId,
      recording: await this.recordingSnapshot(campaignId, auth.user.id),
    });
    this.send(state, 'table.rules', {
      campaignId,
      rules: (await this.options.store.getSettings()).table,
    });
    // Only to an app that was here before (it sends what it last saw): a fresh join is not hung up.
    const left = Math.ceil(((this.ending.get(campaignId) ?? 0) - this.now()) / 1000);
    if (lastSeq !== undefined && left > 0) {
      this.send(state, 'table.hangup', { campaignId, seconds: left });
    }

    if (newlyOnline) {
      this.broadcast(
        campaignId,
        'presence.update',
        {
          campaignId,
          userId: auth.user.id,
          online: true,
          via: state.conn.credential ? 'web' : 'app',
        },
        { exclude: state.conn.id },
      );
    }
  }

  private audioState(state: ConnState, data: ClientData<'audio.state'>): void {
    const auth = state.auth;
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    const status = this.presence.setAudio(
      data.campaignId,
      auth.user.id,
      data.inVoice,
      data.muted,
      data.status,
    );
    this.mirrorVoiceCount();
    this.options.connections?.event(
      data.campaignId,
      auth.user.id,
      data.inVoice ? 'voice-in' : 'voice-out',
    );
    this.broadcast(data.campaignId, 'audio.update', {
      campaignId: data.campaignId,
      userId: auth.user.id,
      inVoice: data.inVoice,
      muted: data.muted,
      status,
    });
    if (!data.inVoice) {
      // Leaving voice also ends "speaking" and drops stats; tell everyone the speaking bit cleared.
      this.broadcast(data.campaignId, 'speaking.update', {
        campaignId: data.campaignId,
        userId: auth.user.id,
        speaking: false,
      });
    }
  }

  private speaking(state: ConnState, data: ClientData<'speaking.set'>): void {
    const auth = state.auth;
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    if (!this.presence.setSpeaking(data.campaignId, auth.user.id, data.speaking)) return;
    this.lastSpoke.set(data.campaignId, this.now());
    // Ephemeral: broadcast but never buffered for replay (a replayed "speaking" would be a lie).
    this.broadcast(data.campaignId, 'speaking.update', {
      campaignId: data.campaignId,
      userId: auth.user.id,
      speaking: data.speaking,
    });
  }

  /** Connection stats go to the DM only (the connection-status screen), never to all players. */
  private async stats(state: ConnState, data: ClientData<'stats.report'>): Promise<void> {
    const auth = state.auth;
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    const stats = {
      rttMs: data.rttMs,
      jitterMs: data.jitterMs,
      packetLossPct: data.packetLossPct,
      at: this.now(),
    };
    if (!this.presence.setStats(data.campaignId, auth.user.id, stats)) return;
    this.options.connections?.sample(data.campaignId, auth.user.id, stats);

    const dmIds = await this.statsAudience(data.campaignId);
    this.broadcast(
      data.campaignId,
      'stats.update',
      { campaignId: data.campaignId, userId: auth.user.id, stats },
      { only: (other) => other.auth !== null && dmIds.has(other.auth.user.id) },
    );
  }

  /**
   * A player reports that the start cue finished playing on their machine. Recorded per player per
   * recording (with an expiry), and shown to the DM so they can see who has heard it.
   */
  private async recordingAck(state: ConnState, data: ClientData<'recording.ack'>): Promise<void> {
    const auth = state.auth;
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    const current = this.recording.current(data.campaignId);
    // An ack for a recording that has since ended (or a different one) is stale; say so.
    if (!current || current.recordingId !== data.recordingId) {
      this.send(state, 'error', {
        code: 'stale_recording',
        message: 'that recording is no longer in progress',
      });
      return;
    }
    await this.acks.ack(data.campaignId, data.recordingId, auth.user.id);
    this.options.onRecordingAck?.(data.campaignId, data.recordingId, auth.user.id);
    const dmIds = await this.dmUserIds(data.campaignId);
    this.broadcast(
      data.campaignId,
      'recording.ack.update',
      { campaignId: data.campaignId, recordingId: data.recordingId, userId: auth.user.id },
      { only: (other) => other.auth !== null && dmIds.has(other.auth.user.id) },
    );
  }

  private async chat(state: ConnState, data: ClientData<'chat.message'>): Promise<void> {
    const auth = state.auth;
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    if (!state.chatLimiter.allow('chat')) {
      this.send(state, 'error', { code: 'rate_limited', message: 'slow down' });
      return;
    }
    const name = await this.displayName(data.campaignId, auth.user);
    const id = randomUUID();
    const at = this.now();
    if (data.to !== undefined) {
      await this.whisper(state, data.campaignId, data.to, { id, name, text: data.text, at });
      return;
    }
    // Whispers ignore kind and lang (above). For a public line, a missing kind is `chat`; anything outside
    // the shared lists is refused, and a language only makes sense on `say`.
    const kind = data.kind ?? 'chat';
    if (!isChatKind(kind)) {
      this.send(state, 'error', { code: 'invalid_kind', message: 'unknown chat kind' });
      return;
    }
    if (data.lang !== undefined && (kind !== 'say' || !isChatLanguageKey(data.lang))) {
      this.send(state, 'error', {
        code: 'invalid_lang',
        message: kind === 'say' ? 'unknown language' : 'a language is only valid on a say line',
      });
      return;
    }
    const lang = data.lang;
    const speaker = data.speaker;
    if (speaker !== undefined && !(await this.dmUserIds(data.campaignId)).has(auth.user.id)) {
      this.send(state, 'error', {
        code: 'forbidden',
        message: 'only the DM can speak as someone else',
      });
      return;
    }
    await this.options.store.putChatMessage({
      id,
      campaignId: data.campaignId,
      senderId: auth.user.id,
      senderName: name,
      recipientId: null,
      text: data.text,
      at,
      kind,
      ...(lang !== undefined ? { lang } : {}),
      ...(speaker !== undefined ? { speaker } : {}),
    });
    // Recall (0.8.0): a table line is findable at once. Fire-and-forget: never slows or fails the line.
    void this.options.liveIndex?.chat({
      id,
      campaignId: data.campaignId,
      senderName: name,
      recipientId: null,
      text: data.text,
      at,
      kind,
      ...(speaker !== undefined ? { speaker } : {}),
    });
    // `id` lets a client that sees the same line twice (replay + history) keep one copy.
    const event = await this.options.replay.append(data.campaignId, 'chat.message', {
      id,
      campaignId: data.campaignId,
      from: { userId: auth.user.id, name },
      text: data.text,
      at,
      kind,
      ...(lang !== undefined ? { lang } : {}),
      ...(speaker !== undefined ? { speaker } : {}),
    });
    if (speaker === undefined) {
      this.broadcast(data.campaignId, event.t, event.d, { seq: event.seq });
    } else {
      // An NPC line: the DM's apps get it whole, everyone else only the character (see `npcView`).
      const dms = await this.dmUserIds(data.campaignId);
      const isDm = (s: ConnState) => s.auth !== null && dms.has(s.auth.user.id);
      const line = event.d as Parameters<typeof npcEventFor>[0];
      this.broadcast(data.campaignId, event.t, event.d, { seq: event.seq, only: isDm });
      this.broadcast(data.campaignId, event.t, npcEventFor(line, false), {
        seq: event.seq,
        only: (s) => !isDm(s),
      });
    }
    await this.tellElsewhere(data.campaignId, 'chat', { except: auth.user.id });
    this.options.onPublicChat?.(data.campaignId, {
      senderId: auth.user.id,
      // The recording hears the character, not the DM's own name.
      senderName: speaker ?? name,
      text: data.text,
      at,
      kind,
    });
    this.pruneChatSometimes(data.campaignId);
  }

  /**
   * Writes a line about the table itself into its chat ("Mira joined Cellar"): kept like any line, so it is still
   * there after a restart or a table switch, and sent to everyone connected. It has no sender, is not unread chat
   * and is not offered to the recording as something said (the recording notes group changes on its own timeline).
   */
  async postNotice(campaignId: string, text: string): Promise<void> {
    const id = randomUUID();
    const at = this.now();
    await this.options.store.putChatMessage({
      id,
      campaignId,
      senderId: null,
      senderName: '',
      recipientId: null,
      text,
      at,
      kind: 'notice',
    });
    const event = await this.options.replay.append(campaignId, 'chat.message', {
      id,
      campaignId,
      from: { userId: '', name: '' },
      text,
      at,
      kind: 'notice',
    });
    this.broadcast(campaignId, event.t, event.d, { seq: event.seq });
    this.pruneChatSometimes(campaignId);
  }

  /**
   * A whisper is private to its sender and recipient (decided 2026-11-07; the DM cannot read
   * player-to-player whispers). It is persisted, but it deliberately does **not** go into the shared
   * replay buffer — every resuming client would be replayed it — and it is sent only to the two
   * people's own sockets. Missed whispers come back per viewer on resume (`recentWhispers`).
   */
  private async whisper(
    state: ConnState,
    campaignId: string,
    toUserId: string,
    line: { id: string; name: string; text: string; at: number },
  ): Promise<void> {
    const auth = state.auth;
    if (!auth) return;
    const recipient =
      toUserId === auth.user.id ? undefined : await this.options.store.getUser(toUserId);
    const membership = recipient
      ? await this.options.store.getMembership(campaignId, recipient.id)
      : undefined;
    if (!recipient || !membership) {
      // Same answer for "not a member" and "yourself", so this cannot be used to probe membership.
      this.send(state, 'error', {
        code: 'invalid_recipient',
        message: 'cannot whisper to that person',
      });
      return;
    }
    await this.options.store.putChatMessage({
      id: line.id,
      campaignId,
      senderId: auth.user.id,
      senderName: line.name,
      recipientId: recipient.id,
      text: line.text,
      at: line.at,
      kind: 'chat',
    });
    const payload = {
      id: line.id,
      campaignId,
      from: { userId: auth.user.id, name: line.name },
      to: { userId: recipient.id, name: await this.displayName(campaignId, recipient) },
      text: line.text,
      at: line.at,
    };
    this.broadcast(campaignId, 'chat.whisper', payload, {
      only: (s) => s.auth?.user.id === auth.user.id || s.auth?.user.id === recipient.id,
    });
    await this.tellElsewhere(campaignId, 'whisper', { only: recipient.id });
    this.pruneChatSometimes(campaignId);
  }

  /**
   * The welcome whisper (protocol 7): the DM's greeting, one persisted whisper per recipient, sent to that person's own
   * sockets only. It is marked `welcome` so the DM's own lists never show six copies of it, and it carries the handout card
   * snapshotted into the row, so an offline player finds it on resume and it still names a deleted handout.
   */
  async announceWelcome(
    campaignId: string,
    recipientIds: string[],
    line: { senderId: string; text: string; card?: WhisperCard },
  ): Promise<void> {
    const sender = await this.options.store.getUser(line.senderId);
    if (!sender) return;
    const senderName = await this.displayName(campaignId, sender);
    for (const recipientId of recipientIds) {
      const recipient = await this.options.store.getUser(recipientId);
      if (!recipient) continue;
      const id = randomUUID();
      const at = Date.now();
      await this.options.store.putChatMessage({
        id,
        campaignId,
        senderId: sender.id,
        senderName,
        recipientId,
        text: line.text,
        at,
        kind: 'chat',
        welcome: true,
        ...(line.card ? { card: line.card } : {}),
      });
      this.broadcast(
        campaignId,
        'chat.whisper',
        {
          id,
          campaignId,
          from: { userId: sender.id, name: senderName },
          to: { userId: recipientId, name: await this.displayName(campaignId, recipient) },
          text: line.text,
          at,
          ...(line.card ? { card: line.card } : {}),
        },
        { only: (s) => s.auth?.user.id === recipientId },
      );
      await this.tellElsewhere(campaignId, 'whisper', { only: recipientId });
    }
    this.pruneChatSometimes(campaignId);
  }

  private chatWrites = 0;
  /** Bounded retention (STATE-AND-RESILIENCE.md): trim a campaign's history every so often, not on every line. */
  private pruneChatSometimes(campaignId: string): void {
    if (++this.chatWrites % 50 !== 0) return;
    void this.options.store.pruneChat(campaignId, CHAT_RETENTION_MESSAGES).catch(() => undefined);
  }

  /** This viewer's recent whispers (sent or received), oldest first. Never anyone else's. */
  private async recentWhispers(campaignId: string, viewerId: string) {
    // Whispers only, read as such: picking them out of the newest 200 lines lost them at a busy table (second review).
    const lines = await this.options.store.listChat(campaignId, viewerId, {
      limit: 50,
      whispersOnly: true,
    });
    const names = new Map<string, string>();
    const nameOf = async (userId: string | null): Promise<string> => {
      if (userId === null) return 'unknown';
      const cached = names.get(userId);
      if (cached !== undefined) return cached;
      const user = await this.options.store.getUser(userId);
      const name = user ? await this.displayName(campaignId, user) : 'unknown';
      names.set(userId, name);
      return name;
    };
    const whispers: ChatMessage[] = lines;
    return Promise.all(
      whispers.map(async (m) => ({
        id: m.id,
        campaignId,
        from: { userId: m.senderId, name: m.senderName },
        to: { userId: m.recipientId, name: await nameOf(m.recipientId) },
        text: m.text,
        at: m.at,
        ...(m.card ? { card: m.card } : {}),
      })),
    );
  }

  /**
   * The DM's soundboard controls. Only the campaign's DM may send these, and only for sounds and
   * scenes in their own library (the runtime checks); a player's attempt is refused, not ignored.
   */
  private async soundFrame(state: ConnState, type: string, raw: unknown): Promise<void> {
    const auth = state.auth;
    const data = raw as { campaignId: string };
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    const refuse = (code: string, message: string) => this.send(state, 'error', { code, message });
    if (!this.soundboard)
      return refuse('unavailable', 'the soundboard is not enabled on this server');
    const membership = await this.options.store.getMembership(data.campaignId, auth.user.id);
    if (membership?.role !== 'dm') return refuse('forbidden', 'only the DM can use the soundboard');
    if (!this.soundLimiter.allow(`${state.conn.id}`)) return refuse('rate_limited', 'slow down');
    const c = data.campaignId;
    // During a private talk the DM's effects are off: only the running scene carries on, and it can be stopped, not changed.
    const inAside = this.options.parties?.snapshot(c).aside != null;
    if (inAside && type !== 'scene.stop' && type !== 'sound.stop')
      return refuse('conflict', 'the DM is in a private talk: effects are off until it ends');
    try {
      switch (type) {
        case 'sound.play': {
          const d = raw as ClientData<'sound.play'>;
          await this.soundboard.play(c, auth.user.id, {
            soundId: d.soundId,
            ...(d.takeId !== undefined ? { takeId: d.takeId } : {}),
            ...(d.mode !== undefined ? { mode: d.mode } : {}),
            ...(d.playId !== undefined ? { playId: d.playId } : {}),
            ...(d.volume !== undefined ? { volume: d.volume } : {}),
            ...(d.to !== undefined ? { to: d.to } : {}),
          });
          return;
        }
        case 'sound.stop':
          this.soundboard.stop(c, (raw as ClientData<'sound.stop'>).playId);
          return;
        case 'scene.start':
          await this.soundboard.startScene(
            c,
            auth.user.id,
            (raw as ClientData<'scene.start'>).sceneId,
          );
          return;
        case 'scene.stop':
          this.soundboard.stopScene(c);
          return;
        case 'sound.volume': {
          const d = raw as ClientData<'sound.volume'>;
          if (d.master !== undefined) this.soundboard.setMaster(c, d.master);
          if (d.player) this.soundboard.setPlayerGain(c, d.player.userId, d.player.gain);
          return;
        }
      }
    } catch (error) {
      if (error instanceof DomainError) return refuse(error.code, error.message);
      throw error;
    }
  }

  /**
   * The DM asks a player's app to mute their microphone, the way a forgotten open mic is handled at a real
   * table. It is a request and nothing more: only that player's connections at this table are told, the server keeps
   * no mute state, and there is no frame that unmutes anyone (the player can unmute themselves at once).
   */
  private async muteRequest(state: ConnState, data: ClientData<'player.mute'>): Promise<void> {
    const auth = state.auth;
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    const refuse = (code: string, message: string) => this.send(state, 'error', { code, message });
    const mine = await this.options.store.getMembership(data.campaignId, auth.user.id);
    if (mine?.role !== 'dm') return refuse('forbidden', 'only the DM can ask a player to mute');
    if (!this.soundLimiter.allow(`mute:${state.conn.id}`))
      return refuse('rate_limited', 'slow down');
    if (!(await this.options.store.getMembership(data.campaignId, data.userId))) {
      return refuse('not_found', 'that person is not at this table');
    }
    for (const other of this.connections.values()) {
      if (other.auth?.user.id === data.userId && other.campaigns.has(data.campaignId)) {
        this.send(other, 'player.muteRequested', { campaignId: data.campaignId });
      }
    }
  }

  /** Voice-group controls: the campaign's DM only. Players are refused, not ignored. */
  private async partyFrame(state: ConnState, type: string, raw: unknown): Promise<void> {
    const auth = state.auth;
    const data = raw as { campaignId: string };
    if (!auth || !this.subscribed(state, data.campaignId)) return;
    const refuse = (code: string, message: string) => this.send(state, 'error', { code, message });
    const parties = this.options.parties;
    if (!parties) return refuse('unavailable', 'voice groups are not enabled on this server');
    const membership = await this.options.store.getMembership(data.campaignId, auth.user.id);
    // The one thing a player may do here: end an aside they are in (never start one).
    const endsOwnAside =
      type === 'party.aside' &&
      (raw as { userId: string | null }).userId === null &&
      parties.snapshot(data.campaignId).aside?.playerId === auth.user.id;
    if (membership?.role !== 'dm' && !endsOwnAside)
      return refuse('forbidden', 'only the DM can manage voice groups');
    if (!this.soundLimiter.allow(`party:${state.conn.id}`))
      return refuse('rate_limited', 'slow down');
    const c = data.campaignId;
    try {
      switch (type) {
        case 'party.create':
          {
            const d = raw as ClientData<'party.create'>;
            await parties.create(c, d.name, d.members);
          }
          return;
        case 'party.rename': {
          const d = raw as ClientData<'party.rename'>;
          await parties.rename(c, d.partyId, d.name);
          return;
        }
        case 'party.delete':
          await parties.delete(c, (raw as ClientData<'party.delete'>).partyId);
          return;
        case 'party.move': {
          const d = raw as ClientData<'party.move'>;
          await parties.move(c, d.userId, d.partyId);
          return;
        }
        case 'party.reset':
          await parties.reset(c);
          return;
        case 'party.aside':
          await parties.aside(c, auth.user.id, (raw as ClientData<'party.aside'>).userId);
          return;
      }
    } catch (error) {
      if (error instanceof DomainError) return refuse(error.code, error.message);
      throw error;
    }
  }

  // ---- helpers ----

  private subscribed(state: ConnState, campaignId: string): boolean {
    if (state.campaigns.has(campaignId)) return true;
    this.send(state, 'error', {
      code: 'not_subscribed',
      message: 'send "resume" for this campaign first',
    });
    return false;
  }

  /**
   * How long (ms) the campaign's DM has had no connection: 0 while they are connected. Players may only
   * step in on a recording once this passes the grace period.
   */
  async dmAwayMs(campaignId: string): Promise<number> {
    const dm = (await this.options.store.listMemberships(campaignId)).find((m) => m.role === 'dm');
    if (!dm) return 0;
    if (this.presence.snapshot(campaignId).some((p) => p.userId === dm.userId && p.online))
      return 0;
    const since = this.lastOnline.get(`${campaignId}:${dm.userId}`) ?? this.startedAt;
    return Math.max(0, this.now() - since);
  }

  /** Nobody connected to a recorded campaign: stop it if that lasts longer than the grace period. */
  private maybeAutoStop(campaignId: string): void {
    if (this.presence.snapshot(campaignId).some((p) => p.online)) return;
    if (!this.recording.current(campaignId) || this.emptyTimers.has(campaignId)) return;
    const timer = setTimeout(() => {
      this.emptyTimers.delete(campaignId);
      if (this.presence.snapshot(campaignId).some((p) => p.online)) return;
      if (!this.recording.current(campaignId)) return;
      console.warn(`[recording] ${campaignId}: nobody connected for the grace period; stopping`);
      this.announceRecording(this.recording.stop(campaignId));
    }, this.graceMs);
    timer.unref();
    this.emptyTimers.set(campaignId, timer);
  }

  private cancelAutoStop(campaignId: string): void {
    const timer = this.emptyTimers.get(campaignId);
    if (timer) clearTimeout(timer);
    this.emptyTimers.delete(campaignId);
  }

  private leave(state: ConnState, campaignId: string): void {
    const auth = state.auth;
    if (!auth) return;
    state.campaigns.delete(campaignId);
    // The DM's own last connection closing ends their sounds, whoever else is still at the table.
    if (
      ![...this.connections.values()].some(
        (s) => s !== state && s.auth?.user.id === auth.user.id && s.campaigns.has(campaignId),
      )
    )
      this.soundboard?.dmLeft(campaignId, auth.user.id);
    // Nobody left at this table: stop its scene timers rather than let them run for no one.
    if (![...this.connections.values()].some((s) => s !== state && s.campaigns.has(campaignId))) {
      this.soundboard?.reset(campaignId);
      this.options.parties?.forgetTable(campaignId);
    }
    if (this.presence.disconnect(campaignId, auth.user.id, state.conn.id)) {
      this.options.connections?.event(campaignId, auth.user.id, 'offline');
      this.lastOnline.set(`${campaignId}:${auth.user.id}`, this.now());
      void this.options.parties?.userOffline(campaignId, auth.user.id).catch(() => undefined);
      this.maybeAutoStop(campaignId);
      this.broadcast(campaignId, 'presence.update', {
        campaignId,
        userId: auth.user.id,
        online: false,
      });
      this.mirrorOnlineCount();
    }
  }

  /**
   * A fire-and-forget mirror of the online-user count into the store (`instance_runtime`), so the
   * records worker can read "is anyone around" without depending on Valkey or this process. Never
   * awaited on the connect/disconnect hot path, never a reason either one fails.
   */
  private mirrorOnlineCount(): void {
    void this.options.store
      .recordOnlineCount(this.presence.onlineUsers(), this.now())
      .catch(() => undefined);
    this.mirrorVoiceCount();
  }

  /**
   * Like the online count: how many are in voice, for the worker's indexing to wait on (key rule 2). Chained, so two
   * quick changes land in order: a stale "1" left behind after everyone left would hold indexing back for good.
   */
  private voiceMirror: Promise<void> = Promise.resolve();
  private mirrorVoiceCount(): void {
    this.voiceMirror = this.voiceMirror.then(() =>
      // Read when the write runs, not when it was queued: the latest count always lands last.
      this.options.store.recordVoiceCount(this.presence.voiceUsers()).catch(() => undefined),
    );
  }

  /**
   * Whether Lore Import has something for the DM to review (protocol 7's shape): to the table's DM connections only.
   * Nothing calls this until 0.9.1.
   */
  announceLoreState(campaignId: string, reviewReady: boolean): void {
    void this.dmUserIds(campaignId)
      .then((dms) =>
        this.broadcast(
          campaignId,
          'lore.state',
          { campaignId, reviewReady } satisfies LoreStateEvent,
          { only: (state) => state.auth != null && dms.has(state.auth.user.id) },
        ),
      )
      .catch((error: unknown) =>
        console.error('[realtime] could not announce a lore import', error),
      );
  }

  /**
   * The campaign timer changed (protocol 7). The DM gets the clock; a player gets the name and the steps, never a
   * time. Nothing calls this until 0.9.2.
   */
  announceTimer(campaignId: string, timer: TimerDm | null, cue: boolean): void {
    void this.dmUserIds(campaignId)
      .then((dms) => {
        const isDm = (state: ConnState) => state.auth != null && dms.has(state.auth.user.id);
        const shown: TimerPublic | null = timer && {
          id: timer.id,
          name: timer.name,
          steps: timer.steps,
          step: timer.step,
          sound: timer.sound,
        };
        this.broadcast(campaignId, 'timer.state', { campaignId, timer, cue }, { only: isDm });
        this.broadcast(
          campaignId,
          'timer.state',
          { campaignId, timer: shown, cue },
          { only: (state) => !isDm(state) },
        );
      })
      .catch((error: unknown) => console.error('[realtime] could not announce the timer', error));
  }

  /** An AI helper connected or left (protocol 7): the whole table is told. Nothing calls this until 0.9.4. */
  announceBridgeState(campaignId: string, connected: boolean): void {
    this.broadcast(campaignId, 'bridge.state', {
      campaignId,
      connected,
    } satisfies BridgeStateEvent);
  }

  // ---- Lore Import's state (0.9.1) ----

  private readonly loreWatches = new Map<
    string,
    { timer: ReturnType<typeof setInterval>; last: LoreWatchState | null }
  >();

  /**
   * Look at this campaign's Lore Import until nothing is running, telling its DM when something changes. Called when
   * a DM arrives and when something is queued; a campaign already watched, or with nothing going on, costs nothing more.
   * The worker is another process, so the database is where progress is seen.
   */
  watchLore(campaignId: string): void {
    const lore = this.options.lore;
    if (!lore || this.loreWatches.has(campaignId)) return;
    const timer = setInterval(
      () => void this.loreTick(campaignId),
      this.options.lorePollMs ?? 5_000,
    );
    timer.unref?.();
    const watch = { timer, last: null as LoreWatchState | null };
    this.loreWatches.set(campaignId, watch);
    void this.loreTick(campaignId);
  }

  private unwatchLore(campaignId: string): void {
    clearInterval(this.loreWatches.get(campaignId)?.timer);
    this.loreWatches.delete(campaignId);
  }

  private async loreTick(campaignId: string): Promise<void> {
    const watch = this.loreWatches.get(campaignId);
    const lore = this.options.lore;
    if (!watch || !lore) return;
    try {
      const dms = await this.dmUserIds(campaignId);
      const here = [...this.connections.values()].some(
        (s) => s.auth != null && s.campaigns.has(campaignId) && dms.has(s.auth.user.id),
      );
      if (!here) return this.unwatchLore(campaignId);
      const now = await lore.state(campaignId);
      if (this.loreWatches.get(campaignId) !== watch) return;
      const last = watch.last;
      watch.last = now;
      if (last && JSON.stringify(last) !== JSON.stringify(now)) {
        const finished =
          now.build?.status === 'done' &&
          (last.build?.status === 'queued' || last.build?.status === 'running');
        this.announceLoreState(campaignId, finished && now.waiting > 0);
      }
      if (!loreActive(now)) this.unwatchLore(campaignId);
    } catch (error) {
      console.error('[realtime] could not look at a lore import', error);
    }
  }

  // ---- Recall's state (row 3) ----

  /** Campaigns whose Recall is still learning while their DM is connected: looked at again until it is not. */
  private readonly recallWatches = new Map<
    string,
    { timer: ReturnType<typeof setInterval>; last: 'off' | 'learning' | 'ready' }
  >();

  /** A DM joined: warm the model, and watch a learning Recall until it is ready. Never holds up the join. */
  private async recallOnDmJoin(
    campaignId: string,
    current: 'off' | 'learning' | 'ready',
  ): Promise<void> {
    const recall = this.options.recall;
    if (!recall) return;
    void recall.warmUp(campaignId).catch(() => undefined);
    if (current !== 'learning' || this.recallWatches.has(campaignId)) return;
    const timer = setInterval(
      () => void this.recallTick(campaignId),
      this.options.recallPollMs ?? 30_000,
    );
    timer.unref?.();
    this.recallWatches.set(campaignId, { timer, last: current });
  }

  private async recallTick(campaignId: string): Promise<void> {
    const watch = this.recallWatches.get(campaignId);
    if (!watch || !this.options.recall) return;
    const dms = await this.dmUserIds(campaignId);
    const dmHere = (state: ConnState) =>
      state.auth != null && state.campaigns.has(campaignId) && dms.has(state.auth.user.id);
    if (![...this.connections.values()].some(dmHere)) {
      clearInterval(watch.timer);
      this.recallWatches.delete(campaignId);
      return;
    }
    const now = await this.options.recall.state(campaignId).catch(() => watch.last);
    if (now !== watch.last) {
      watch.last = now;
      this.broadcast(campaignId, 'recall.state', { campaignId, state: now }, { only: dmHere });
    }
    if (now !== 'learning') {
      clearInterval(watch.timer);
      this.recallWatches.delete(campaignId);
    }
  }

  private drop(state: ConnState, reason: string): void {
    this.send(state, 'auth.revoked', { code: 'session_invalid' });
    state.conn.close(CloseCode.Unauthorized, reason);
    this.closed(state.conn.id);
  }

  /** Everyone in the campaign as a client lists them: account, active character, presence, and (for the DM) link stats. */
  private async rosterMembers(
    campaignId: string,
    viewerIsDm: boolean,
    known?: Awaited<ReturnType<Store['listMemberships']>>,
  ) {
    const { store } = this.options;
    const memberships = known ?? (await store.listMemberships(campaignId));
    const live = new Map(this.presence.snapshot(campaignId).map((p) => [p.userId, p]));
    // Each member's user and character are read together, not one member after another.
    const loaded = await Promise.all(
      memberships.map(async (membership) => {
        const [user, character] = await Promise.all([
          store.getUser(membership.userId),
          membership.activeCharacterId
            ? store.getCharacter(membership.activeCharacterId)
            : Promise.resolve(undefined),
        ]);
        return { membership, user, character };
      }),
    );
    const members = [];
    for (const { membership, user, character } of loaded) {
      if (!user) continue;
      const presence = live.get(user.id);
      members.push({
        userId: user.id,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl ?? null,
        role: membership.role,
        character: character
          ? {
              name: character.name,
              avatarUrl: character.avatarUrl,
              className: character.className,
              race: character.race,
              level: character.level,
              // The public D&D Beyond address of the linked sheet; the apps open it in the browser.
              sheetUrl: character.sourceUrl ?? null,
              // The linked sheet's numbers, for the hover card: everyone at the table sees them (Andy, 2026-11-18).
              sheet: character.sheet,
            }
          : null,
        online: presence?.online ?? false,
        via: presence?.online ? presence.via : null,
        inVoice: presence?.inVoice ?? false,
        muted: presence?.muted ?? true,
        status: presence?.status ?? 'offline',
        speaking: presence?.speaking ?? false,
        ...(viewerIsDm ? { stats: presence?.stats ?? null } : {}),
      });
    }
    return members;
  }

  private async recallStateFor(campaignId: string): Promise<'off' | 'learning' | 'ready'> {
    const state = await this.options.recall!.state(campaignId).catch(() => 'off' as const);
    void this.recallOnDmJoin(campaignId, state);
    return state;
  }

  private async snapshot(campaignId: string, viewerIsDm: boolean, viewerId: string) {
    const { replay } = this.options;
    const members = await this.rosterMembers(campaignId, viewerIsDm);

    // From the database, not the replay buffer: the buffer is short-lived, so a restart would empty the chat.
    const recent = (
      await this.options.store.listChat(campaignId, viewerId, { limit: SNAPSHOT_CHAT_LINES })
    ).filter((m) => m.recipientId === null);
    return {
      campaignId,
      epoch: await replay.epoch(campaignId),
      seq: await replay.latestSeq(campaignId),
      members,
      // The same shape as a live `chat.message` frame's data.
      recentChat: recent.map((line) => {
        const m = npcMessageFor(line, viewerIsDm);
        return {
          id: m.id,
          campaignId,
          // A character's line has no account for a player (`''`, as in a live line); a notice has none at all.
          from: { userId: m.senderId ?? (m.speaker ? '' : m.senderId), name: m.senderName },
          text: m.text,
          at: m.at,
          kind: m.kind,
          ...(m.lang ? { lang: m.lang } : {}),
          ...(m.speaker ? { speaker: m.speaker } : {}),
        };
      }),
      ...(this.options.unreadSessions
        ? { unreadSessions: await this.options.unreadSessions(campaignId, viewerId) }
        : {}),
      ...(!viewerIsDm && this.options.unreadHandouts
        ? { unreadHandouts: await this.options.unreadHandouts(campaignId, viewerId) }
        : {}),
      // Row 3 (0.8.0): the DM's alone.
      ...(viewerIsDm && this.options.recall
        ? { recall: await this.recallStateFor(campaignId) }
        : {}),
      // Unread notifications, the viewer's own (missed while the app was closed).
      notifications: this.options.schedule
        ? (
            await this.options.schedule.listNotifications(viewerId, { unreadOnly: true, limit: 50 })
          ).map(notificationView)
        : [],
      // Protocol 7: no timer until 0.9.2 and no AI helper until 0.9.4.
      timer: null,
      aiHelper: false,
      // Only this viewer's own whispers; never part of the shared stream.
      recentWhispers: await this.recentWhispers(campaignId, viewerId),
    };
  }

  /**
   * The *current* recording state for a joining client, including whether this person has already
   * heard the cue. The client decides from `acknowledged` whether to play it — a blip-reconnect
   * says `true` and stays quiet; a late joiner says `false` and hears it before being captured.
   */
  private async recordingSnapshot(campaignId: string, viewerId: string) {
    const current = this.recording.current(campaignId);
    if (!current) return null;
    await this.refreshProcessing();
    return {
      processing: this.processing,
      recordingId: current.recordingId,
      status: current.status,
      startedAt: current.startedAt,
      graceSeconds: Math.round(this.graceMs / 1000),
      acknowledged: await this.acks.hasAcked(campaignId, current.recordingId, viewerId),
    };
  }

  /**
   * Who gets link stats (the DM), kept for {@link STATS_AUDIENCE_MS}: every player's app reports every 5 s, and each
   * report read the membership list (second review). Only for stats: a DM swap may send a few seconds of link numbers
   * to the old DM. Anything private (replays, acks) still reads the list every time.
   */
  private async statsAudience(campaignId: string): Promise<Set<string>> {
    const kept = this.dmCache.get(campaignId);
    if (kept && kept.until > this.now()) return kept.ids;
    const ids = await this.dmUserIds(campaignId);
    this.dmCache.set(campaignId, { ids, until: this.now() + STATS_AUDIENCE_MS });
    return ids;
  }

  private async dmUserIds(campaignId: string): Promise<Set<string>> {
    const memberships = await this.options.store.listMemberships(campaignId);
    return new Set(memberships.filter((m) => m.role === 'dm').map((m) => m.userId));
  }

  private async displayName(campaignId: string, user: User): Promise<string> {
    const membership = await this.options.store.getMembership(campaignId, user.id);
    const character = membership?.activeCharacterId
      ? await this.options.store.getCharacter(membership.activeCharacterId)
      : undefined;
    return character?.name ?? user.displayName;
  }

  private send(
    state: ConnState,
    t: string,
    d: unknown,
    options: { seq?: number; id?: string | undefined } = {},
  ): void {
    state.conn.send(
      serverFrame(t, d, {
        ts: this.now(),
        ...(options.seq === undefined ? {} : { seq: options.seq }),
        ...(options.id === undefined ? {} : { id: options.id }),
      }),
    );
  }

  private sendEvent(
    state: ConnState,
    _campaignId: string,
    event: BufferedEvent,
    viewerIsDm: boolean,
  ): void {
    // A replayed NPC line is masked for a player exactly as the live one was.
    const data =
      event.t === 'chat.message'
        ? npcEventFor(event.d as Parameters<typeof npcEventFor>[0], viewerIsDm)
        : event.d;
    this.send(state, event.t, data, { seq: event.seq });
  }

  private broadcast(
    campaignId: string,
    t: string,
    d: unknown,
    options: { seq?: number; exclude?: string; only?: (state: ConnState) => boolean } = {},
  ): void {
    for (const state of this.connections.values()) {
      if (!state.auth || !state.campaigns.has(campaignId)) continue;
      if (options.exclude === state.conn.id) continue;
      if (options.only && !options.only(state)) continue;
      this.send(state, t, d, options.seq === undefined ? {} : { seq: options.seq });
    }
  }
}

// Re-exported so the transport adapter and tests share one source of truth for valid frame types.
export const CLIENT_FRAME_TYPES = Object.keys(clientData) as ClientType[];

/** The players' roster is the DM's without the link stats (they are the DM's alone). */
function withoutStats<T extends { stats?: unknown }>(members: T[]): Omit<T, 'stats'>[] {
  return members.map(({ stats: _stats, ...rest }) => rest);
}
