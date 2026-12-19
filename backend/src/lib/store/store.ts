import type { CharacterState } from '@vtt-chat-app/shared';

import type {
  Campaign,
  CampaignSummary,
  ChatMessage,
  Character,
  Invite,
  InstanceSettings,
  JoinRequest,
  JoinRequestStatus,
  OpenCampaign,
  DeviceRequest,
  SignupRequest,
  SignupRequestStatus,
  MagicLink,
  Membership,
  Session,
  User,
} from '../../types/index.js';

export interface CharacterSnapshot {
  recordingId: string;
  characterId: string;
  phase: 'start' | 'during' | 'end';
  state: CharacterState;
  takenAt: number;
}

/**
 * Everything the services need from storage. Postgres implements it for real
 * (`migrations/0081_baseline.sql`); `MemoryStore` implements it for tests and for running the
 * services without a database. Kept to plain get/put/list so both are trivial to keep honest.
 */
export interface Store {
  getSettings(): Promise<InstanceSettings>;
  putSettings(settings: InstanceSettings): Promise<void>;

  /**
   * Mirrors the backend's in-memory online-user count (`presence.ts`) so the records worker can
   * read it without depending on Valkey or the backend process itself. A disposable, best-effort
   * signal, never presence's own source of truth.
   */
  recordOnlineCount(count: number, now: number): Promise<void>;
  /** The voice-room headcount, mirrored for the worker (0.8.0: local indexing waits while anyone is in voice). */
  recordVoiceCount(count: number): Promise<void>;
  voiceUserCount(): Promise<number>;
  onlineUserCount(): Promise<number>;

  countUsers(): Promise<number>;
  /** Every account, oldest first. For the Admin CLI; not used on a request path. */
  listUsers(): Promise<User[]>;
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  putUser(user: User): Promise<void>;
  /**
   * Removes an account and what is only theirs: sign-ins, codes, memberships, characters, whispers to them, reads and
   * preferences. What they left in a campaign (chat, handouts, loot) stays with no author. The invites they made go
   * too. The caller checks they DM no campaign and are not the last Admin. False when the account does not exist.
   */
  deleteUser(userId: string): Promise<boolean>;
  /** Records when the weekly digest last considered this account, touching nothing else; does nothing if the account is gone. */
  setLastDigestAt(userId: string, at: number): Promise<void>;

  getSession(id: string): Promise<Session | undefined>;
  listSessionsForUser(userId: string): Promise<Session[]>;
  putSession(session: Session): Promise<void>;

  getMagicLinkByHash(tokenHash: string): Promise<MagicLink | undefined>;
  putMagicLink(link: MagicLink): Promise<void>;
  /**
   * Deletes sign-in rows nobody can use any more, so the tables stop growing (24/7 review, 2026-12-12):
   * sessions revoked or last seen before `sessionsBefore`, and magic links that expired before
   * `linksBefore`. Returns how many of each went.
   */
  pruneSignIns(cutoffs: {
    sessionsBefore: number;
    linksBefore: number;
  }): Promise<{ sessions: number; magicLinks: number }>;

  putDeviceRequest(request: DeviceRequest): Promise<void>;
  getDeviceRequest(id: string): Promise<DeviceRequest | undefined>;
  getDeviceRequestByCodeHash(userCodeHash: string): Promise<DeviceRequest | undefined>;
  deleteExpiredDeviceRequests(now: number): Promise<void>;

  /** Which of these recordings this person has marked read. */
  listSessionReads(userId: string, recordingIds: string[]): Promise<Set<string>>;
  setSessionRead(userId: string, recordingId: string, read: boolean, at: number): Promise<void>;
  /** Records the approver if the request is still unexpired and unapproved; true for exactly one caller. */
  markDeviceRequestApproved(id: string, userId: string, now: number): Promise<boolean>;
  /** Marks the request delivered if it was not already; true for exactly one caller. */
  markDeviceRequestDelivered(id: string, now: number): Promise<boolean>;

  putSignupRequest(request: SignupRequest): Promise<void>;
  getSignupRequest(id: string): Promise<SignupRequest | undefined>;
  /** Oldest first; every status when none is given. */
  listSignupRequests(status?: SignupRequestStatus): Promise<SignupRequest[]>;

  getCampaign(id: string): Promise<Campaign | undefined>;
  putCampaign(campaign: Campaign): Promise<void>;
  /** How many campaigns the instance has, of any kind. */
  countCampaigns(): Promise<number>;
  /** Every campaign, oldest first, with its player count and DM's name, for the operator (`vtt-admin campaign list`). */
  listCampaignSummaries(): Promise<CampaignSummary[]>;
  /**
   * Removes a campaign and the rows that belong to it (members, characters, chat, handouts, loot, sessions,
   * recordings and their transcripts). False when it does not exist. Files are not touched here.
   */
  deleteCampaign(campaignId: string): Promise<boolean>;

  /** The DM's Allow-join switch. False when the campaign does not exist. */
  setCampaignAllowJoin(campaignId: string, allowJoin: boolean): Promise<boolean>;
  /**
   * Campaigns whose DM allows joining, by name: the DM's display name and how many players, nothing
   * about who they are. The instance master switch is the caller's to check.
   */
  listOpenCampaigns(): Promise<OpenCampaign[]>;

  /** Stores a new pending request; false (nothing stored) if that person already has one pending there. */
  createJoinRequest(request: JoinRequest): Promise<boolean>;
  getJoinRequest(id: string): Promise<JoinRequest | undefined>;
  /** Oldest first; every status when none is given. */
  listJoinRequestsForCampaign(
    campaignId: string,
    status?: JoinRequestStatus,
  ): Promise<JoinRequest[]>;
  /** Oldest first; every status when none is given. */
  listJoinRequestsForUser(userId: string, status?: JoinRequestStatus): Promise<JoinRequest[]>;
  /** Moves a still-pending request to `status`; true for exactly one caller, so a double click decides once. */
  decideJoinRequest(
    id: string,
    status: Exclude<JoinRequestStatus, 'pending'>,
    decidedBy: string | null,
    at: number,
  ): Promise<boolean>;
  countOpenJoinRequestsByUser(userId: string): Promise<number>;

  getMembership(campaignId: string, userId: string): Promise<Membership | undefined>;
  listMemberships(campaignId: string): Promise<Membership[]>;
  listMembershipsForUser(userId: string): Promise<Membership[]>;
  putMembership(membership: Membership): Promise<void>;
  removeMembership(campaignId: string, userId: string): Promise<void>;

  getCharacter(id: string): Promise<Character | undefined>;
  /** One person's characters in one campaign, by name. */
  listCharacters(userId: string, campaignId: string): Promise<Character[]>;
  putCharacter(character: Character): Promise<void>;
  /** Removes a character. A membership that had it active or parked stops pointing at it (the database nulls it). */
  deleteCharacter(id: string): Promise<void>;
  /** Characters linked to a D&D Beyond sheet, least recently synced first. */
  listLinkedCharacters(): Promise<Character[]>;

  /**
   * How a linked character's sheet read at a recording's start or stop (a second one replaces it) or while it ran (all
   * are kept).
   * The records worker reads these (`RecordsStore.characterStates`).
   */
  putCharacterSnapshot(snapshot: CharacterSnapshot): Promise<void>;

  /** Notes that `userId` uploaded the portrait stored under `id` (see `listUnusedAvatarFiles`). */
  recordAvatarFile(id: string, userId: string, at: number): Promise<void>;
  /** Uploaded portraits older than `olderThan` that no account or character uses (`avatar:<id>`). */
  listUnusedAvatarFiles(olderThan: number): Promise<string[]>;
  deleteAvatarFile(id: string): Promise<void>;

  getInviteByHash(codeHash: string): Promise<Invite | undefined>;
  putInvite(invite: Invite): Promise<void>;
  /** Revokes every invite of a campaign that is still usable. Returns how many were. */
  revokeInvitesForCampaign(campaignId: string, at: number): Promise<number>;

  putChatMessage(message: ChatMessage): Promise<void>;
  /**
   * The newest `limit` messages **this viewer may see** (the table's, plus whispers they sent or
   * received), oldest first, optionally only those before `before`. The viewer filter lives here so
   * no caller can forget it. `whispersOnly` keeps only the viewer's whispers (a reconnect's catch-up).
   */
  listChat(
    campaignId: string,
    viewerId: string,
    options: { before?: number; limit: number; whispersOnly?: boolean },
  ): Promise<ChatMessage[]>;
  /** When this person last read this table's chat (epoch ms), or `undefined` if never recorded. */
  getChatReadAt(userId: string, campaignId: string): Promise<number | undefined>;
  setChatReadAt(userId: string, campaignId: string, at: number): Promise<void>;
  /**
   * What is new to this person since `since`: public lines (not their own) and whispers sent to them. Whispers between
   * other people are never counted, and no text leaves the store.
   */
  countUnreadChat(
    campaignId: string,
    userId: string,
    since: number,
  ): Promise<{ chat: number; whispers: number }>;
  /** Keeps only the newest `keep` messages of a campaign (bounded retention). Returns how many went. */
  pruneChat(campaignId: string, keep: number): Promise<number>;

  /**
   * Runs `work` as one atomic unit: either every write inside it lands or none does. Used where
   * several rows must change together (a DM swap touches two memberships).
   */
  transaction<T>(work: (store: Store) => Promise<T>): Promise<T>;
}
