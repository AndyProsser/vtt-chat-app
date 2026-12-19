import { DEFAULT_INSTANCE_SETTINGS } from '../../consts/index.js';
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
import type { Store, CharacterSnapshot } from './store.js';

const membershipKey = (campaignId: string, userId: string): string => `${campaignId}:${userId}`;

interface Data {
  settings: InstanceSettings;
  users: Map<string, User>;
  sessions: Map<string, Session>;
  magicLinks: Map<string, MagicLink>;
  deviceRequests: Map<string, DeviceRequest>;
  signupRequests: Map<string, SignupRequest>;
  campaigns: Map<string, Campaign>;
  joinRequests: Map<string, JoinRequest>;
  memberships: Map<string, Membership>;
  characters: Map<string, Character>;
  avatarFiles: Map<string, { userId: string; createdAt: number }>;
  chat: ChatMessage[];
  invites: Map<string, Invite>;
  onlineUsers: number;
}

function emptyData(): Data {
  return {
    settings: { ...DEFAULT_INSTANCE_SETTINGS },
    users: new Map(),
    sessions: new Map(),
    magicLinks: new Map(),
    deviceRequests: new Map(),
    signupRequests: new Map(),
    campaigns: new Map(),
    joinRequests: new Map(),
    memberships: new Map(),
    characters: new Map(),
    avatarFiles: new Map(),
    chat: [],
    invites: new Map(),
    onlineUsers: 0,
  };
}

/** Copies on the way in and out so callers can't mutate stored rows by accident. */
const copy = <T>(value: T): T => structuredClone(value);

export class MemoryStore implements Store {
  private data: Data = emptyData();

  getSettings = async (): Promise<InstanceSettings> => copy(this.data.settings);
  putSettings = async (settings: InstanceSettings): Promise<void> => {
    this.data.settings = copy(settings);
  };

  recordOnlineCount = async (count: number): Promise<void> => {
    this.data.onlineUsers = count;
  };
  private voiceUsers = 0;
  recordVoiceCount = async (count: number): Promise<void> => {
    this.voiceUsers = count;
  };
  voiceUserCount = async (): Promise<number> => this.voiceUsers;
  onlineUserCount = async (): Promise<number> => this.data.onlineUsers;

  countUsers = async (): Promise<number> => this.data.users.size;
  listUsers = async (): Promise<User[]> =>
    [...this.data.users.values()].sort((a, b) => a.createdAt - b.createdAt).map(copy);
  getUser = async (id: string): Promise<User | undefined> =>
    copyOrUndefined(this.data.users.get(id));
  getUserByEmail = async (email: string): Promise<User | undefined> =>
    copyOrUndefined([...this.data.users.values()].find((user) => user.email === email));
  putUser = async (user: User): Promise<void> => {
    this.data.users.set(user.id, copy(user));
  };

  setLastDigestAt = async (userId: string, at: number): Promise<void> => {
    const user = this.data.users.get(userId);
    if (user) this.data.users.set(userId, { ...user, lastDigestAt: at });
  };

  deleteUser = async (userId: string): Promise<boolean> => {
    const user = this.data.users.get(userId);
    if (!user) return false;
    this.data.users.delete(userId);
    const drop = <T>(map: Map<string, T>, gone: (row: T) => boolean): void => {
      for (const [key, row] of map) if (gone(row)) map.delete(key);
    };
    drop(this.data.sessions, (s) => s.userId === userId);
    drop(this.data.magicLinks, (l) => l.email === user.email);
    drop(this.data.deviceRequests, (r) => r.approvedUserId === userId);
    drop(this.data.joinRequests, (r) => r.userId === userId);
    drop(this.data.memberships, (m) => m.userId === userId);
    drop(this.data.characters, (c) => c.userId === userId);
    drop(this.data.avatarFiles, (f) => f.userId === userId);
    drop(this.data.invites, (i) => i.createdBy === userId);
    this.data.chat = this.data.chat
      .filter((m) => m.recipientId !== userId)
      .map((m) => (m.senderId === userId ? { ...m, senderId: null } : m));
    return true;
  };

  getSession = async (id: string): Promise<Session | undefined> =>
    copyOrUndefined(this.data.sessions.get(id));
  listSessionsForUser = async (userId: string): Promise<Session[]> =>
    [...this.data.sessions.values()].filter((s) => s.userId === userId).map(copy);
  putSession = async (session: Session): Promise<void> => {
    this.data.sessions.set(session.id, copy(session));
  };

  getMagicLinkByHash = async (tokenHash: string): Promise<MagicLink | undefined> =>
    copyOrUndefined([...this.data.magicLinks.values()].find((l) => l.tokenHash === tokenHash));
  putMagicLink = async (link: MagicLink): Promise<void> => {
    this.data.magicLinks.set(link.id, copy(link));
  };
  pruneSignIns = async (c: { sessionsBefore: number; linksBefore: number }) => {
    let sessions = 0;
    let magicLinks = 0;
    for (const [id, s] of this.data.sessions) {
      const revokedLongAgo = s.revokedAt !== null && s.revokedAt < c.sessionsBefore;
      if (revokedLongAgo || s.lastSeenAt < c.sessionsBefore) {
        this.data.sessions.delete(id);
        sessions += 1;
      }
    }
    for (const [id, l] of this.data.magicLinks) {
      if (l.expiresAt < c.linksBefore) {
        this.data.magicLinks.delete(id);
        magicLinks += 1;
      }
    }
    return { sessions, magicLinks };
  };

  putDeviceRequest = async (request: DeviceRequest): Promise<void> => {
    this.data.deviceRequests.set(request.id, copy(request));
  };
  getDeviceRequest = async (id: string): Promise<DeviceRequest | undefined> =>
    copyOrUndefined(this.data.deviceRequests.get(id));
  getDeviceRequestByCodeHash = async (hash: string): Promise<DeviceRequest | undefined> =>
    copyOrUndefined([...this.data.deviceRequests.values()].find((r) => r.userCodeHash === hash));
  private readonly chatReads = new Map<string, number>();
  getChatReadAt = async (userId: string, campaignId: string) =>
    this.chatReads.get(`${userId}:${campaignId}`);
  setChatReadAt = async (userId: string, campaignId: string, at: number) =>
    void this.chatReads.set(`${userId}:${campaignId}`, at);
  countUnreadChat = async (campaignId: string, userId: string, since: number) => {
    const fresh = this.data.chat.filter(
      (m) =>
        m.campaignId === campaignId && m.at > since && m.senderId !== userId && m.kind !== 'notice',
    );
    return {
      chat: fresh.filter((m) => m.recipientId === null).length,
      whispers: fresh.filter((m) => m.recipientId === userId).length,
    };
  };

  private readonly sessionReads = new Set<string>();
  listSessionReads = async (userId: string, recordingIds: string[]): Promise<Set<string>> =>
    new Set(recordingIds.filter((id) => this.sessionReads.has(`${userId}:${id}`)));
  setSessionRead = async (userId: string, recordingId: string, read: boolean): Promise<void> => {
    if (read) this.sessionReads.add(`${userId}:${recordingId}`);
    else this.sessionReads.delete(`${userId}:${recordingId}`);
  };

  deleteExpiredDeviceRequests = async (now: number): Promise<void> => {
    for (const [id, r] of this.data.deviceRequests) {
      if (r.expiresAt <= now) this.data.deviceRequests.delete(id);
    }
  };
  markDeviceRequestApproved = async (id: string, userId: string, now: number): Promise<boolean> => {
    const row = this.data.deviceRequests.get(id);
    if (!row || row.approvedUserId !== null || row.expiresAt <= now) return false;
    row.approvedUserId = userId;
    return true;
  };
  markDeviceRequestDelivered = async (id: string, now: number): Promise<boolean> => {
    const row = this.data.deviceRequests.get(id);
    if (!row || row.deliveredAt !== null) return false;
    row.deliveredAt = now;
    return true;
  };

  putSignupRequest = async (request: SignupRequest): Promise<void> => {
    this.data.signupRequests.set(request.id, copy(request));
  };
  getSignupRequest = async (id: string): Promise<SignupRequest | undefined> =>
    copyOrUndefined(this.data.signupRequests.get(id));
  listSignupRequests = async (status?: SignupRequestStatus): Promise<SignupRequest[]> =>
    [...this.data.signupRequests.values()]
      .filter((r) => status === undefined || r.status === status)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(copy);

  getCampaign = async (id: string): Promise<Campaign | undefined> =>
    copyOrUndefined(this.data.campaigns.get(id));
  putCampaign = async (campaign: Campaign): Promise<void> => {
    this.data.campaigns.set(campaign.id, copy(campaign));
  };

  setCampaignAllowJoin = async (campaignId: string, allowJoin: boolean): Promise<boolean> => {
    const row = this.data.campaigns.get(campaignId);
    if (!row) return false;
    row.allowJoin = allowJoin;
    return true;
  };

  listOpenCampaigns = async (): Promise<OpenCampaign[]> =>
    [...this.data.campaigns.values()]
      .filter((c) => c.allowJoin)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .map((c) => {
        const members = [...this.data.memberships.values()].filter((m) => m.campaignId === c.id);
        const dm = members.find((m) => m.role === 'dm');
        return {
          id: c.id,
          name: c.name,
          dmName: (dm && this.data.users.get(dm.userId)?.displayName) ?? '',
          playerCount: members.filter((m) => m.role === 'player').length,
        };
      });

  createJoinRequest = async (request: JoinRequest): Promise<boolean> => {
    const clash = [...this.data.joinRequests.values()].some(
      (r) =>
        r.status === 'pending' &&
        r.campaignId === request.campaignId &&
        r.userId === request.userId,
    );
    if (clash && request.status === 'pending') return false;
    this.data.joinRequests.set(request.id, copy(request));
    return true;
  };
  getJoinRequest = async (id: string): Promise<JoinRequest | undefined> =>
    copyOrUndefined(this.data.joinRequests.get(id));
  listJoinRequestsForCampaign = async (
    campaignId: string,
    status?: JoinRequestStatus,
  ): Promise<JoinRequest[]> =>
    [...this.data.joinRequests.values()]
      .filter((r) => r.campaignId === campaignId && (status === undefined || r.status === status))
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .map(copy);
  listJoinRequestsForUser = async (
    userId: string,
    status?: JoinRequestStatus,
  ): Promise<JoinRequest[]> =>
    [...this.data.joinRequests.values()]
      .filter((r) => r.userId === userId && (status === undefined || r.status === status))
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .map(copy);
  decideJoinRequest = async (
    id: string,
    status: Exclude<JoinRequestStatus, 'pending'>,
    decidedBy: string | null,
    at: number,
  ): Promise<boolean> => {
    const row = this.data.joinRequests.get(id);
    if (!row || row.status !== 'pending') return false;
    row.status = status;
    row.decidedAt = at;
    row.decidedBy = decidedBy;
    return true;
  };
  countOpenJoinRequestsByUser = async (userId: string): Promise<number> =>
    [...this.data.joinRequests.values()].filter(
      (r) => r.userId === userId && r.status === 'pending',
    ).length;

  countCampaigns = async (): Promise<number> => this.data.campaigns.size;

  listCampaignSummaries = async (): Promise<CampaignSummary[]> =>
    [...this.data.campaigns.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((campaign) => {
        const seats = [...this.data.memberships.values()].filter(
          (m) => m.campaignId === campaign.id,
        );
        const dm = seats.find((m) => m.role === 'dm');
        return {
          campaign: copy(campaign),
          members: seats.length,
          dmName: (dm && this.data.users.get(dm.userId)?.displayName) ?? null,
        };
      });

  deleteCampaign = async (campaignId: string): Promise<boolean> => {
    if (!this.data.campaigns.delete(campaignId)) return false;
    for (const [key, m] of this.data.memberships) {
      if (m.campaignId === campaignId) this.data.memberships.delete(key);
    }
    for (const [id, c] of this.data.characters) {
      if (c.campaignId === campaignId) this.data.characters.delete(id);
    }
    for (const [id, r] of this.data.joinRequests) {
      if (r.campaignId === campaignId) this.data.joinRequests.delete(id);
    }
    for (const [code, i] of this.data.invites) {
      if (i.campaignId === campaignId) this.data.invites.delete(code);
    }
    this.data.chat = this.data.chat.filter((m) => m.campaignId !== campaignId);
    return true;
  };

  getMembership = async (campaignId: string, userId: string): Promise<Membership | undefined> =>
    copyOrUndefined(this.data.memberships.get(membershipKey(campaignId, userId)));
  listMemberships = async (campaignId: string): Promise<Membership[]> =>
    [...this.data.memberships.values()].filter((m) => m.campaignId === campaignId).map(copy);
  listMembershipsForUser = async (userId: string): Promise<Membership[]> =>
    [...this.data.memberships.values()].filter((m) => m.userId === userId).map(copy);
  putMembership = async (membership: Membership): Promise<void> => {
    this.data.memberships.set(
      membershipKey(membership.campaignId, membership.userId),
      copy(membership),
    );
  };

  removeMembership = async (campaignId: string, userId: string): Promise<void> => {
    this.data.memberships.delete(membershipKey(campaignId, userId));
  };

  getCharacter = async (id: string): Promise<Character | undefined> =>
    copyOrUndefined(this.data.characters.get(id));
  listCharacters = async (userId: string, campaignId: string): Promise<Character[]> =>
    [...this.data.characters.values()]
      .filter((c) => c.userId === userId && c.campaignId === campaignId)
      .map(copy)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  listLinkedCharacters = async (): Promise<Character[]> =>
    [...this.data.characters.values()]
      .filter((c) => c.sourceUrl !== null)
      .map(copy)
      .sort((a, b) => (a.syncedAt ?? 0) - (b.syncedAt ?? 0) || a.id.localeCompare(b.id));
  /** By recording, character and phase, and by time for those read in between. */
  characterSnapshots = new Map<string, CharacterSnapshot>();
  putCharacterSnapshot = async (s: CharacterSnapshot): Promise<void> => {
    const reading = s.phase === 'during' ? s.takenAt : 0;
    this.characterSnapshots.set(
      `${s.recordingId} ${s.characterId} ${s.phase} ${reading}`,
      structuredClone(s),
    );
  };

  putCharacter = async (character: Character): Promise<void> => {
    this.data.characters.set(character.id, copy(character));
  };
  deleteCharacter = async (id: string): Promise<void> => {
    for (const [key, s] of this.characterSnapshots)
      if (s.characterId === id) this.characterSnapshots.delete(key);
    this.data.characters.delete(id);
    // Like the database's ON DELETE SET NULL: nothing keeps pointing at a character that is gone.
    for (const [key, m] of this.data.memberships) {
      if (m.activeCharacterId === id || m.suspendedCharacterId === id)
        this.data.memberships.set(key, {
          ...m,
          activeCharacterId: m.activeCharacterId === id ? null : m.activeCharacterId,
          suspendedCharacterId: m.suspendedCharacterId === id ? null : m.suspendedCharacterId,
        });
    }
  };

  recordAvatarFile = async (id: string, userId: string, at: number): Promise<void> => {
    this.data.avatarFiles.set(id, { userId, createdAt: at });
  };
  listUnusedAvatarFiles = async (olderThan: number): Promise<string[]> => {
    const used = new Set<string>();
    const note = (value: string | null | undefined) => {
      if (value?.startsWith('avatar:')) used.add(value.slice('avatar:'.length));
    };
    for (const u of this.data.users.values()) note(u.avatarUrl);
    for (const c of this.data.characters.values()) note(c.avatarUrl);
    return [...this.data.avatarFiles]
      .filter(([id, f]) => f.createdAt < olderThan && !used.has(id))
      .map(([id]) => id);
  };
  deleteAvatarFile = async (id: string): Promise<void> => {
    this.data.avatarFiles.delete(id);
  };

  getInviteByHash = async (codeHash: string): Promise<Invite | undefined> =>
    copyOrUndefined([...this.data.invites.values()].find((i) => i.codeHash === codeHash));
  putInvite = async (invite: Invite): Promise<void> => {
    this.data.invites.set(invite.id, copy(invite));
  };

  revokeInvitesForCampaign = async (campaignId: string, at: number): Promise<number> => {
    let revoked = 0;
    for (const invite of this.data.invites.values()) {
      if (invite.campaignId === campaignId && invite.revokedAt === null && invite.expiresAt > at) {
        invite.revokedAt = at;
        revoked += 1;
      }
    }
    return revoked;
  };

  putChatMessage = async (m: ChatMessage): Promise<void> => {
    this.data.chat.push(copy(m));
  };

  listChat = async (
    campaignId: string,
    viewerId: string,
    options: { before?: number; limit: number; whispersOnly?: boolean },
  ): Promise<ChatMessage[]> =>
    this.data.chat
      .filter(
        (m) =>
          m.campaignId === campaignId &&
          (m.recipientId === null || m.recipientId === viewerId || m.senderId === viewerId) &&
          // The welcome is the DM's greeting to each player: the DM's own list would be six copies of it.
          !(m.welcome === true && m.senderId === viewerId) &&
          (!options.whispersOnly || m.recipientId !== null) &&
          (options.before === undefined || m.at < options.before),
      )
      .sort((a, b) => a.at - b.at)
      .slice(-options.limit)
      .map(copy);

  pruneChat = async (campaignId: string, keep: number): Promise<number> => {
    const mine = this.data.chat
      .filter((m) => m.campaignId === campaignId)
      .sort((a, b) => a.at - b.at);
    const drop = new Set(mine.slice(0, Math.max(0, mine.length - keep)));
    this.data.chat = this.data.chat.filter((m) => !drop.has(m));
    return drop.size;
  };

  /** Snapshot-and-restore: if `work` throws, every write it made is rolled back. */
  async transaction<T>(work: (store: Store) => Promise<T>): Promise<T> {
    const snapshot = structuredClone(this.data);
    try {
      return await work(this);
    } catch (error) {
      this.data = snapshot;
      throw error;
    }
  }
}

function copyOrUndefined<T>(value: T | undefined): T | undefined {
  return value === undefined ? undefined : copy(value);
}
