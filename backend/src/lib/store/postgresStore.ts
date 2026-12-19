import { normaliseTableRules } from '@vtt-chat-app/shared';
import { normaliseAiSettings, type BardId } from '@vtt-chat-app/shared';
import pg from 'pg';

import { DEFAULT_INSTANCE_SETTINGS } from '../../consts/index.js';
import type {
  Campaign,
  CampaignSummary,
  ChatMessage,
  Character,
  InstanceSettings,
  JoinRequest,
  JoinRequestStatus,
  OpenCampaign,
  Invite,
  DeviceRequest,
  SignupRequest,
  SignupRequestStatus,
  MagicLink,
  Membership,
  Session,
  User,
  WhisperCard,
} from '../../types/index.js';
import type { Store, CharacterSnapshot } from './store.js';

/** The slice of `pg.Pool` / `pg.PoolClient` the store uses, so a transaction can reuse the same code. */
interface Queryable {
  query<R extends pg.QueryResultRow>(text: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
}

type Row = Record<string, unknown>;

/** BIGINT (OID 20) arrives as a string by default; epoch milliseconds fit a JS number exactly. */
const BIGINT_OID = 20;
/** SQLSTATE for a malformed value, e.g. a non-UUID string compared against a UUID column. */
const INVALID_TEXT_REPRESENTATION = '22P02';
const parseBigint = (value: string): number => Number(value);

/**
 * Limits for the server's own pool (second review, 2026-12-12). Without them a few slow queries could take every
 * connection and the next caller (a recording start or stop, which saves before it is announced) would wait forever
 * instead of failing and being retried. The CLI keeps the plain pool: an export or a restore may rightly take minutes.
 */
export const SERVER_POOL: pg.PoolConfig = {
  max: 20,
  // Waiting this long for a free connection is an error, not a hang.
  connectionTimeoutMillis: 10_000,
  // No single statement holds a connection longer than this (migrations lift it; see migrate.ts).
  statement_timeout: 60_000,
  // A transaction left open by a bug cannot hold its locks for good.
  idle_in_transaction_session_timeout: 60_000,
};

export function createPool(connectionString: string, extra: pg.PoolConfig = {}): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    ...extra,
    types: {
      getTypeParser: (oid, format) =>
        oid === BIGINT_OID ? parseBigint : pg.types.getTypeParser(oid, format),
    },
  });
  // An idle connection that Postgres drops (a restart, a network blip, an idle timeout) is reported here. Without a
  // listener Node treats it as an uncaught error and the whole process exits, taking live voice and an open recording
  // with it. The pool has already discarded that connection and opens a new one for the next query.
  pool.on('error', (error) =>
    console.error(
      `[backend] database connection lost (the next query reconnects): ${error.message}`,
    ),
  );
  return pool;
}

const nullable = <T>(value: T | null | undefined): T | null => value ?? null;

const toUser = (r: Row): User => ({
  id: r.id as string,
  email: r.email as string,
  displayName: r.display_name as string,
  avatarUrl: nullable(r.avatar_url as string | null),
  passwordHash: nullable(r.password_hash as string | null),
  isAdmin: r.is_admin as boolean,
  consentVersion: r.consent_version as string,
  consentAt: r.consent_at as number,
  createdAt: r.created_at as number,
  emailDigest: (r.email_digest as boolean | null | undefined) ?? false,
  lastDigestAt:
    (r.last_digest_at as number | string | null | undefined) == null
      ? null
      : Number(r.last_digest_at),
});

const toSession = (r: Row): Session => ({
  id: r.id as string,
  userId: r.user_id as string,
  tokenHash: r.token_hash as string,
  deviceLabel: nullable(r.device_label as string | null),
  deviceOs: nullable(r.device_os as string | null),
  deviceBrowser: nullable(r.device_browser as string | null),
  deviceKind: nullable(r.device_kind as string | null),
  createdAt: r.created_at as number,
  lastSeenAt: r.last_seen_at as number,
  revokedAt: nullable(r.revoked_at as number | null),
});

const toDeviceRequest = (r: Row): DeviceRequest => ({
  id: r.id as string,
  userCodeHash: r.user_code_hash as string,
  pollSecretHash: r.poll_secret_hash as string,
  deviceLabel: nullable(r.device_label as string | null),
  requestIp: nullable(r.request_ip as string | null),
  userAgent: nullable(r.user_agent as string | null),
  createdAt: r.created_at as number,
  expiresAt: r.expires_at as number,
  approvedUserId: nullable(r.approved_user_id as string | null),
  deliveredAt: nullable(r.delivered_at as number | null),
});

const toSignupRequest = (r: Row): SignupRequest => ({
  id: r.id as string,
  email: r.email as string,
  displayName: r.display_name as string,
  message: r.message as string,
  status: r.status as SignupRequestStatus,
  createdAt: r.created_at as number,
  decidedAt: nullable(r.decided_at as number | null),
});

const toMagicLink = (r: Row): MagicLink => ({
  id: r.id as string,
  email: r.email as string,
  purpose: r.purpose as MagicLink['purpose'],
  tokenHash: r.token_hash as string,
  createdAt: r.created_at as number,
  expiresAt: r.expires_at as number,
  usedAt: nullable(r.used_at as number | null),
});

const toCampaign = (r: Row): Campaign => ({
  id: r.id as string,
  name: r.name as string,
  description: r.description as string,
  createdAt: r.created_at as number,
  allowJoin: r.allow_join as boolean,
  bard: r.bard as BardId,
});

const toJoinRequest = (r: Row): JoinRequest => ({
  id: r.id as string,
  campaignId: r.campaign_id as string,
  userId: r.user_id as string,
  message: r.message as string,
  status: r.status as JoinRequestStatus,
  createdAt: r.created_at as number,
  decidedAt: nullable(r.decided_at as number | null),
  decidedBy: nullable(r.decided_by as string | null),
});

const toMembership = (r: Row): Membership => ({
  campaignId: r.campaign_id as string,
  userId: r.user_id as string,
  role: r.role as Membership['role'],
  activeCharacterId: nullable(r.active_character_id as string | null),
  suspendedCharacterId: nullable(r.suspended_character_id as string | null),
  joinedAt: r.joined_at as number,
});

const toCharacter = (r: Row): Character => ({
  id: r.id as string,
  userId: r.user_id as string,
  campaignId: r.campaign_id as string,
  name: r.name as string,
  className: nullable(r.class_name as string | null),
  race: nullable(r.race as string | null),
  level: nullable(r.level as number | null),
  avatarUrl: nullable(r.avatar_url as string | null),
  sourceUrl: nullable(r.source_url as string | null),
  syncedAt: r.synced_at === null || r.synced_at === undefined ? null : Number(r.synced_at),
  sourceAvatar: nullable(r.source_avatar as string | null),
  sheet: (r.sheet as Character['sheet'] | null | undefined) ?? null,
});

const toChat = (r: Row): ChatMessage => ({
  id: r.id as string,
  campaignId: r.campaign_id as string,
  senderId: nullable(r.sender_id as string | null),
  senderName: r.sender_name as string,
  recipientId: nullable(r.recipient_id as string | null),
  text: r.text as string,
  at: r.at as number,
  kind: ((r.kind as ChatMessage['kind'] | null | undefined) ?? 'chat') as ChatMessage['kind'],
  ...(typeof r.lang === 'string' ? { lang: r.lang } : {}),
  ...(typeof r.speaker === 'string' ? { speaker: r.speaker } : {}),
  ...(r.card ? { card: r.card as WhisperCard } : {}),
  ...(r.welcome === true ? { welcome: true } : {}),
});

const toInvite = (r: Row): Invite => ({
  id: r.id as string,
  campaignId: r.campaign_id as string,
  codeHash: r.code_hash as string,
  createdBy: r.created_by as string,
  createdAt: r.created_at as number,
  expiresAt: r.expires_at as number,
  uses: r.uses as number,
  revokedAt: nullable(r.revoked_at as number | null),
});

/**
 * The real `Store`: plain get/put/list over the tables in `migrations/`. Every `put` is an upsert
 * keyed on the primary key, matching how `MemoryStore` behaves. Construct with a pool from
 * {@link createPool}; run migrations first (`migrate.ts`).
 */
export class PostgresStore implements Store {
  /** `pool` is set only on the root store; inside a transaction `db` is the one checked-out client. */
  constructor(
    private readonly db: Queryable,
    private readonly pool: pg.Pool | undefined = db instanceof pg.Pool ? db : undefined,
  ) {}

  /**
   * Reads take ids that arrive from clients (a token's session id, a campaign id in a URL). A value
   * that isn't a UUID can't match any row, so Postgres' "invalid input syntax for type uuid"
   * (22P02) means "not found", not a server error. Writes are not wrapped: they always carry ids we minted.
   */
  private async select(text: string, values: unknown[]): Promise<Row[]> {
    try {
      return (await this.db.query<Row>(text, values)).rows;
    } catch (error) {
      if ((error as { code?: string }).code === INVALID_TEXT_REPRESENTATION) return [];
      throw error;
    }
  }

  private async one<T>(
    map: (r: Row) => T,
    text: string,
    values: unknown[],
  ): Promise<T | undefined> {
    const rows = await this.select(text, values);
    return rows[0] === undefined ? undefined : map(rows[0]);
  }

  private async many<T>(map: (r: Row) => T, text: string, values: unknown[] = []): Promise<T[]> {
    return (await this.select(text, values)).map(map);
  }

  async getSettings(): Promise<InstanceSettings> {
    const { rows } = await this.db.query<Row>('SELECT * FROM instance_settings WHERE id = 1');
    const r = rows[0];
    if (r === undefined) return { ...DEFAULT_INSTANCE_SETTINGS };
    return {
      campaignCreation: r.campaign_creation as InstanceSettings['campaignCreation'],
      signupRequests: r.signup_requests as InstanceSettings['signupRequests'],
      campaignDirectory: r.campaign_directory as InstanceSettings['campaignDirectory'],
      usageCounters: (r.usage_counters as InstanceSettings['usageCounters'] | undefined) ?? 'off',
      audioPurgeOnNextSession:
        r.audio_purge_on_next_session as InstanceSettings['audioPurgeOnNextSession'],
      offlineLimitDays: r.offline_limit_days as number,
      inviteExpiryDays: r.invite_expiry_days as number,
      maxRecordingTables: (r.max_recording_tables as number | undefined) ?? 2,
      table: normaliseTableRules(r.table_rules),
      consentVersion: r.consent_version as string,
      ai: normaliseAiSettings(r.ai),
    };
  }

  async putSettings(s: InstanceSettings): Promise<void> {
    await this.db.query(
      `INSERT INTO instance_settings (id, campaign_creation, offline_limit_days, invite_expiry_days, consent_version, ai, signup_requests, campaign_directory, audio_purge_on_next_session, max_recording_tables, table_rules, usage_counters)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET campaign_creation = $1, offline_limit_days = $2,
         invite_expiry_days = $3, consent_version = $4, ai = $5, signup_requests = $6,
         campaign_directory = $7, audio_purge_on_next_session = $8, max_recording_tables = $9,
         table_rules = $10, usage_counters = $11`,
      [
        s.campaignCreation,
        s.offlineLimitDays,
        s.inviteExpiryDays,
        s.consentVersion,
        JSON.stringify(s.ai),
        s.signupRequests,
        s.campaignDirectory,
        s.audioPurgeOnNextSession,
        s.maxRecordingTables,
        JSON.stringify(s.table),
        s.usageCounters,
      ],
    );
  }

  async recordOnlineCount(count: number, now: number): Promise<void> {
    await this.db.query(
      'UPDATE instance_runtime SET online_users = $1, updated_at = $2 WHERE id = 1',
      [count, new Date(now)],
    );
  }

  async recordVoiceCount(count: number): Promise<void> {
    await this.db.query('UPDATE instance_runtime SET voice_users = $1 WHERE id = 1', [count]);
  }

  async voiceUserCount(): Promise<number> {
    const { rows } = await this.db.query<Row>(
      'SELECT voice_users FROM instance_runtime WHERE id = 1',
    );
    return (rows[0]?.voice_users as number | undefined) ?? 0;
  }

  async onlineUserCount(): Promise<number> {
    const { rows } = await this.db.query<Row>(
      'SELECT online_users FROM instance_runtime WHERE id = 1',
    );
    return (rows[0]?.online_users as number | undefined) ?? 0;
  }

  async countUsers(): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>('SELECT count(*) AS n FROM users');
    return Number(rows[0]?.n ?? 0);
  }

  listUsers = (): Promise<User[]> =>
    this.many(toUser, 'SELECT * FROM users ORDER BY created_at, id');

  getUser = (id: string): Promise<User | undefined> =>
    this.one(toUser, 'SELECT * FROM users WHERE id = $1', [id]);

  getUserByEmail = (email: string): Promise<User | undefined> =>
    this.one(toUser, 'SELECT * FROM users WHERE email = $1', [email]);

  async putUser(u: User): Promise<void> {
    await this.db.query(
      `INSERT INTO users (id, email, display_name, password_hash, is_admin, consent_version, consent_at, created_at, avatar_url, email_digest, last_digest_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET email = $2, display_name = $3, password_hash = $4,
         is_admin = $5, consent_version = $6, consent_at = $7, created_at = $8, avatar_url = $9, email_digest = $10, last_digest_at = $11`,
      [
        u.id,
        u.email,
        u.displayName,
        u.passwordHash,
        u.isAdmin,
        u.consentVersion,
        u.consentAt,
        u.createdAt,
        u.avatarUrl ?? null,
        u.emailDigest ?? false,
        u.lastDigestAt ?? null,
      ],
    );
  }

  async setLastDigestAt(userId: string, at: number): Promise<void> {
    await this.db.query('UPDATE users SET last_digest_at = $2 WHERE id = $1', [userId, at]);
  }

  getSession = (id: string): Promise<Session | undefined> =>
    this.one(toSession, 'SELECT * FROM sessions WHERE id = $1', [id]);

  listSessionsForUser = (userId: string): Promise<Session[]> =>
    this.many(toSession, 'SELECT * FROM sessions WHERE user_id = $1 ORDER BY created_at, id', [
      userId,
    ]);

  async putSession(s: Session): Promise<void> {
    await this.db.query(
      `INSERT INTO sessions (id, user_id, token_hash, device_label, created_at, last_seen_at, revoked_at,
         device_os, device_browser, device_kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET user_id = $2, token_hash = $3, device_label = $4,
         created_at = $5, last_seen_at = $6, revoked_at = $7, device_os = $8, device_browser = $9,
         device_kind = $10`,
      [
        s.id,
        s.userId,
        s.tokenHash,
        s.deviceLabel,
        s.createdAt,
        s.lastSeenAt,
        s.revokedAt,
        s.deviceOs,
        s.deviceBrowser,
        s.deviceKind,
      ],
    );
  }

  getMagicLinkByHash = (tokenHash: string): Promise<MagicLink | undefined> =>
    this.one(toMagicLink, 'SELECT * FROM magic_links WHERE token_hash = $1', [tokenHash]);

  async putMagicLink(l: MagicLink): Promise<void> {
    await this.db.query(
      `INSERT INTO magic_links (id, email, purpose, token_hash, created_at, expires_at, used_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET email = $2, purpose = $3, token_hash = $4,
         created_at = $5, expires_at = $6, used_at = $7`,
      [l.id, l.email, l.purpose, l.tokenHash, l.createdAt, l.expiresAt, l.usedAt],
    );
  }

  async pruneSignIns(c: {
    sessionsBefore: number;
    linksBefore: number;
  }): Promise<{ sessions: number; magicLinks: number }> {
    const sessions = await this.db.query(
      'DELETE FROM sessions WHERE revoked_at < $1 OR last_seen_at < $1',
      [c.sessionsBefore],
    );
    const links = await this.db.query('DELETE FROM magic_links WHERE expires_at < $1', [
      c.linksBefore,
    ]);
    return { sessions: sessions.rowCount ?? 0, magicLinks: links.rowCount ?? 0 };
  }

  async putDeviceRequest(d: DeviceRequest): Promise<void> {
    await this.db.query(
      `INSERT INTO device_requests (id, user_code_hash, poll_secret_hash, device_label, request_ip,
         created_at, expires_at, approved_user_id, delivered_at, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET user_code_hash = $2, poll_secret_hash = $3, device_label = $4,
         request_ip = $5, created_at = $6, expires_at = $7, approved_user_id = $8, delivered_at = $9,
         user_agent = $10`,
      [
        d.id,
        d.userCodeHash,
        d.pollSecretHash,
        d.deviceLabel,
        d.requestIp,
        d.createdAt,
        d.expiresAt,
        d.approvedUserId,
        d.deliveredAt,
        d.userAgent,
      ],
    );
  }

  getDeviceRequest = (id: string): Promise<DeviceRequest | undefined> =>
    this.one(toDeviceRequest, 'SELECT * FROM device_requests WHERE id = $1', [id]);

  getDeviceRequestByCodeHash = (hash: string): Promise<DeviceRequest | undefined> =>
    this.one(toDeviceRequest, 'SELECT * FROM device_requests WHERE user_code_hash = $1', [hash]);

  async putSignupRequest(r: SignupRequest): Promise<void> {
    await this.db.query(
      `INSERT INTO signup_requests (id, email, display_name, message, status, created_at, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET email = $2, display_name = $3, message = $4, status = $5,
         created_at = $6, decided_at = $7`,
      [r.id, r.email, r.displayName, r.message, r.status, r.createdAt, r.decidedAt],
    );
  }

  getSignupRequest = (id: string): Promise<SignupRequest | undefined> =>
    this.one(toSignupRequest, 'SELECT * FROM signup_requests WHERE id = $1', [id]);

  listSignupRequests = (status?: SignupRequestStatus): Promise<SignupRequest[]> =>
    status === undefined
      ? this.many(toSignupRequest, 'SELECT * FROM signup_requests ORDER BY created_at, id')
      : this.many(
          toSignupRequest,
          'SELECT * FROM signup_requests WHERE status = $1 ORDER BY created_at, id',
          [status],
        );

  async listSessionReads(userId: string, recordingIds: string[]): Promise<Set<string>> {
    if (recordingIds.length === 0) return new Set();
    const { rows } = await this.db.query(
      'SELECT recording_id FROM session_reads WHERE user_id = $1 AND recording_id = ANY($2::uuid[])',
      [userId, recordingIds],
    );
    return new Set(rows.map((r) => r.recording_id as string));
  }

  async setSessionRead(
    userId: string,
    recordingId: string,
    read: boolean,
    at: number,
  ): Promise<void> {
    if (read) {
      await this.db.query(
        `INSERT INTO session_reads (user_id, recording_id, read_at) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, recording_id) DO NOTHING`,
        [userId, recordingId, at],
      );
    } else {
      await this.db.query('DELETE FROM session_reads WHERE user_id = $1 AND recording_id = $2', [
        userId,
        recordingId,
      ]);
    }
  }

  async deleteExpiredDeviceRequests(now: number): Promise<void> {
    await this.db.query('DELETE FROM device_requests WHERE expires_at <= $1', [now]);
  }

  async markDeviceRequestApproved(id: string, userId: string, now: number): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE device_requests SET approved_user_id = $2
       WHERE id = $1 AND approved_user_id IS NULL AND expires_at > $3`,
      [id, userId, now],
    );
    return result.rowCount === 1;
  }

  async markDeviceRequestDelivered(id: string, now: number): Promise<boolean> {
    const result = await this.db.query(
      'UPDATE device_requests SET delivered_at = $2 WHERE id = $1 AND delivered_at IS NULL',
      [id, now],
    );
    return result.rowCount === 1;
  }

  getCampaign = (id: string): Promise<Campaign | undefined> =>
    this.one(toCampaign, 'SELECT * FROM campaigns WHERE id = $1', [id]);

  async putCampaign(c: Campaign): Promise<void> {
    await this.db.query(
      `INSERT INTO campaigns (id, name, description, created_at, allow_join, bard) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET name = $2, description = $3, created_at = $4, allow_join = $5, bard = $6`,
      [c.id, c.name, c.description, c.createdAt, c.allowJoin, c.bard],
    );
  }

  async setCampaignAllowJoin(campaignId: string, allowJoin: boolean): Promise<boolean> {
    const result = await this.db.query('UPDATE campaigns SET allow_join = $2 WHERE id = $1', [
      campaignId,
      allowJoin,
    ]);
    return result.rowCount === 1;
  }

  listOpenCampaigns = (): Promise<OpenCampaign[]> =>
    this.many(
      (r) => ({
        id: r.id as string,
        name: r.name as string,
        dmName: (r.dm_name as string | null) ?? '',
        playerCount: Number(r.player_count),
      }),
      `SELECT c.id, c.name,
         (SELECT u.display_name FROM memberships m JOIN users u ON u.id = m.user_id
            WHERE m.campaign_id = c.id AND m.role = 'dm' LIMIT 1) AS dm_name,
         (SELECT count(*) FROM memberships m WHERE m.campaign_id = c.id AND m.role = 'player') AS player_count
       FROM campaigns c WHERE c.allow_join ORDER BY c.name, c.id`,
    );

  async createJoinRequest(r: JoinRequest): Promise<boolean> {
    const result = await this.db.query(
      `INSERT INTO join_requests (id, campaign_id, user_id, message, status, created_at, decided_at, decided_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
      [r.id, r.campaignId, r.userId, r.message, r.status, r.createdAt, r.decidedAt, r.decidedBy],
    );
    return result.rowCount === 1;
  }

  getJoinRequest = (id: string): Promise<JoinRequest | undefined> =>
    this.one(toJoinRequest, 'SELECT * FROM join_requests WHERE id = $1', [id]);

  listJoinRequestsForCampaign = (
    campaignId: string,
    status?: JoinRequestStatus,
  ): Promise<JoinRequest[]> =>
    this.many(
      toJoinRequest,
      `SELECT * FROM join_requests WHERE campaign_id = $1 AND ($2::text IS NULL OR status = $2)
       ORDER BY created_at, id`,
      [campaignId, status ?? null],
    );

  listJoinRequestsForUser = (userId: string, status?: JoinRequestStatus): Promise<JoinRequest[]> =>
    this.many(
      toJoinRequest,
      `SELECT * FROM join_requests WHERE user_id = $1 AND ($2::text IS NULL OR status = $2)
       ORDER BY created_at, id`,
      [userId, status ?? null],
    );

  async decideJoinRequest(
    id: string,
    status: Exclude<JoinRequestStatus, 'pending'>,
    decidedBy: string | null,
    at: number,
  ): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE join_requests SET status = $2, decided_by = $3, decided_at = $4
       WHERE id = $1 AND status = 'pending'`,
      [id, status, decidedBy, at],
    );
    return result.rowCount === 1;
  }

  async countOpenJoinRequestsByUser(userId: string): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>(
      "SELECT count(*) AS n FROM join_requests WHERE user_id = $1 AND status = 'pending'",
      [userId],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async countCampaigns(): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>('SELECT count(*) AS n FROM campaigns');
    return Number(rows[0]?.n ?? 0);
  }

  async listCampaignSummaries(): Promise<CampaignSummary[]> {
    const { rows } = await this.db.query(
      `SELECT c.*,
         (SELECT count(*) FROM memberships m WHERE m.campaign_id = c.id) AS members,
         (SELECT u.display_name FROM memberships m JOIN users u ON u.id = m.user_id
           WHERE m.campaign_id = c.id AND m.role = 'dm' LIMIT 1) AS dm_name
       FROM campaigns c ORDER BY c.created_at, c.id`,
    );
    return rows.map((r) => ({
      campaign: toCampaign(r),
      members: Number(r.members),
      dmName: (r.dm_name as string | null) ?? null,
    }));
  }

  async deleteUser(userId: string): Promise<boolean> {
    const user = await this.getUser(userId);
    if (!user) return false;
    return this.transaction(async (tx) => {
      const db = (tx as PostgresStore).db;
      // The few references with no ON DELETE rule; everything else cascades or is set to null.
      await db.query('DELETE FROM invites WHERE created_by = $1', [userId]);
      await db.query('DELETE FROM recall_marks WHERE dm_user_id = $1', [userId]);
      await db.query('DELETE FROM magic_links WHERE email = $1', [user.email]);
      const result = await db.query('DELETE FROM users WHERE id = $1', [userId]);
      return (result.rowCount ?? 0) > 0;
    });
  }

  async deleteCampaign(campaignId: string): Promise<boolean> {
    // Everything that belongs to it goes by ON DELETE CASCADE.
    const result = await this.db.query('DELETE FROM campaigns WHERE id = $1', [campaignId]);
    return (result.rowCount ?? 0) > 0;
  }

  getMembership = (campaignId: string, userId: string): Promise<Membership | undefined> =>
    this.one(toMembership, 'SELECT * FROM memberships WHERE campaign_id = $1 AND user_id = $2', [
      campaignId,
      userId,
    ]);

  listMemberships = (campaignId: string): Promise<Membership[]> =>
    this.many(
      toMembership,
      'SELECT * FROM memberships WHERE campaign_id = $1 ORDER BY joined_at, user_id',
      [campaignId],
    );

  listMembershipsForUser = (userId: string): Promise<Membership[]> =>
    this.many(
      toMembership,
      'SELECT * FROM memberships WHERE user_id = $1 ORDER BY joined_at, campaign_id',
      [userId],
    );

  async putMembership(m: Membership): Promise<void> {
    await this.db.query(
      `INSERT INTO memberships (campaign_id, user_id, role, active_character_id, suspended_character_id, joined_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (campaign_id, user_id) DO UPDATE SET role = $3, active_character_id = $4,
         suspended_character_id = $5, joined_at = $6`,
      [m.campaignId, m.userId, m.role, m.activeCharacterId, m.suspendedCharacterId, m.joinedAt],
    );
  }

  async removeMembership(campaignId: string, userId: string): Promise<void> {
    await this.db.query('DELETE FROM memberships WHERE campaign_id = $1 AND user_id = $2', [
      campaignId,
      userId,
    ]);
  }

  getCharacter = (id: string): Promise<Character | undefined> =>
    this.one(toCharacter, 'SELECT * FROM characters WHERE id = $1', [id]);

  async listCharacters(userId: string, campaignId: string): Promise<Character[]> {
    const { rows } = await this.db.query<Row>(
      'SELECT * FROM characters WHERE user_id = $1 AND campaign_id = $2 ORDER BY name, id',
      [userId, campaignId],
    );
    return rows.map(toCharacter);
  }

  async recordAvatarFile(id: string, userId: string, at: number): Promise<void> {
    await this.db.query(
      'INSERT INTO avatar_files (id, user_id, created_at) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING',
      [id, userId, at],
    );
  }

  async listUnusedAvatarFiles(olderThan: number): Promise<string[]> {
    const { rows } = await this.db.query(
      `SELECT f.id FROM avatar_files f
       WHERE f.created_at < $1
         AND NOT EXISTS (SELECT 1 FROM users u WHERE u.avatar_url = 'avatar:' || f.id)
         AND NOT EXISTS (SELECT 1 FROM characters c WHERE c.avatar_url = 'avatar:' || f.id)`,
      [olderThan],
    );
    return rows.map((r) => r.id as string);
  }

  async deleteAvatarFile(id: string): Promise<void> {
    await this.db.query('DELETE FROM avatar_files WHERE id = $1', [id]);
  }

  async listLinkedCharacters(): Promise<Character[]> {
    const { rows } = await this.db.query(
      'SELECT * FROM characters WHERE source_url IS NOT NULL ORDER BY synced_at NULLS FIRST, id',
    );
    return rows.map(toCharacter);
  }

  async putCharacter(c: Character): Promise<void> {
    await this.db.query(
      `INSERT INTO characters (id, user_id, campaign_id, name, class_name, race, level, avatar_url, source_url, synced_at, source_avatar, sheet)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET user_id = $2, campaign_id = $3, name = $4, class_name = $5,
         race = $6, level = $7, avatar_url = $8, source_url = $9, synced_at = $10, source_avatar = $11, sheet = $12`,
      [
        c.id,
        c.userId,
        c.campaignId,
        c.name,
        c.className,
        c.race,
        c.level,
        c.avatarUrl,
        c.sourceUrl,
        c.syncedAt,
        c.sourceAvatar,
        c.sheet === null ? null : JSON.stringify(c.sheet),
      ],
    );
  }

  async putCharacterSnapshot(s: CharacterSnapshot): Promise<void> {
    await this.db.query(
      `INSERT INTO character_snapshots (recording_id, character_id, phase, state, taken_at, reading)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (recording_id, character_id, phase, reading) DO UPDATE SET state = $4, taken_at = $5`,
      [
        s.recordingId,
        s.characterId,
        s.phase,
        JSON.stringify(s.state),
        s.takenAt,
        s.phase === 'during' ? s.takenAt : 0,
      ],
    );
  }

  async deleteCharacter(id: string): Promise<void> {
    await this.db.query('DELETE FROM characters WHERE id = $1', [id]);
  }

  getInviteByHash = (codeHash: string): Promise<Invite | undefined> =>
    this.one(toInvite, 'SELECT * FROM invites WHERE code_hash = $1', [codeHash]);

  async putInvite(i: Invite): Promise<void> {
    await this.db.query(
      `INSERT INTO invites (id, campaign_id, code_hash, created_by, created_at, expires_at, uses, revoked_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET campaign_id = $2, code_hash = $3, created_by = $4,
         created_at = $5, expires_at = $6, uses = $7, revoked_at = $8`,
      [i.id, i.campaignId, i.codeHash, i.createdBy, i.createdAt, i.expiresAt, i.uses, i.revokedAt],
    );
  }

  async revokeInvitesForCampaign(campaignId: string, at: number): Promise<number> {
    const result = await this.db.query(
      'UPDATE invites SET revoked_at = $2 WHERE campaign_id = $1 AND revoked_at IS NULL AND expires_at > $2',
      [campaignId, at],
    );
    return result.rowCount ?? 0;
  }

  async putChatMessage(m: ChatMessage): Promise<void> {
    await this.db.query(
      `INSERT INTO chat_messages (id, campaign_id, sender_id, sender_name, recipient_id, text, at, kind, lang, speaker, card, welcome)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO NOTHING`,
      [
        m.id,
        m.campaignId,
        m.senderId,
        m.senderName,
        m.recipientId,
        m.text,
        m.at,
        m.kind,
        m.lang ?? null,
        m.speaker ?? null,
        m.card ? JSON.stringify(m.card) : null,
        m.welcome === true,
      ],
    );
  }

  listChat(
    campaignId: string,
    viewerId: string,
    options: { before?: number; limit: number; whispersOnly?: boolean },
  ): Promise<ChatMessage[]> {
    // Newest `limit` the viewer may see, returned oldest first. The visibility rule is the WHERE clause.
    return this.many(
      toChat,
      `SELECT * FROM (
         SELECT * FROM chat_messages
          WHERE campaign_id = $1
            AND (recipient_id IS NULL OR recipient_id = $2 OR sender_id = $2)
            AND NOT (welcome AND sender_id = $2)
            AND ($3::bigint IS NULL OR at < $3)
            AND (NOT $5::boolean OR recipient_id IS NOT NULL)
          ORDER BY at DESC, id DESC
          LIMIT $4) newest
        ORDER BY at, id`,
      [campaignId, viewerId, options.before ?? null, options.limit, options.whispersOnly === true],
    );
  }

  async getChatReadAt(userId: string, campaignId: string): Promise<number | undefined> {
    const { rows } = await this.db.query(
      'SELECT read_at FROM chat_reads WHERE user_id = $1 AND campaign_id = $2',
      [userId, campaignId],
    );
    return rows[0] ? Number(rows[0].read_at) : undefined;
  }

  async setChatReadAt(userId: string, campaignId: string, at: number): Promise<void> {
    await this.db.query(
      `INSERT INTO chat_reads (user_id, campaign_id, read_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, campaign_id) DO UPDATE SET read_at = $3`,
      [userId, campaignId, at],
    );
  }

  async countUnreadChat(
    campaignId: string,
    userId: string,
    since: number,
  ): Promise<{ chat: number; whispers: number }> {
    const { rows } = await this.db.query(
      `SELECT count(*) FILTER (WHERE recipient_id IS NULL) AS chat,
              count(*) FILTER (WHERE recipient_id = $2) AS whispers
         FROM chat_messages
        WHERE campaign_id = $1 AND at > $3 AND sender_id IS DISTINCT FROM $2
          AND kind <> 'notice'`,
      [campaignId, userId, since],
    );
    return { chat: Number(rows[0]?.chat ?? 0), whispers: Number(rows[0]?.whispers ?? 0) };
  }

  async pruneChat(campaignId: string, keep: number): Promise<number> {
    const result = await this.db.query(
      `DELETE FROM chat_messages WHERE campaign_id = $1 AND id NOT IN (
         SELECT id FROM chat_messages WHERE campaign_id = $1 ORDER BY at DESC, id DESC LIMIT $2)`,
      [campaignId, keep],
    );
    return result.rowCount ?? 0;
  }

  /**
   * One real database transaction on one checked-out connection. Called from inside a transaction
   * it simply joins it (no savepoints — nothing nests transactions today).
   */
  async transaction<T>(work: (store: Store) => Promise<T>): Promise<T> {
    if (this.pool === undefined) return work(this);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(new PostgresStore(client, undefined));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Releases the pool. Only meaningful on the root store. */
  async close(): Promise<void> {
    await this.pool?.end();
  }
}
