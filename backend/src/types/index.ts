import type { AiSettings, BardId, ChatKind, TableRules } from '@vtt-chat-app/shared';

/**
 * Domain types for accounts, campaigns and sessions. The shapes match
 * `backend/migrations/0081_baseline.sql`; the decisions behind them are in CLAUDE.md §11.
 * Timestamps are epoch milliseconds so tests can drive a fake clock.
 */

export interface User {
  id: string;
  /** Lower-cased. */
  email: string;
  displayName: string;
  /** The person's own portrait (`avatar:<id>` or `emblem:<name>`), if they set one. */
  avatarUrl?: string | null;
  /** `null` for accounts that only sign in by magic link or OIDC. */
  passwordHash: string | null;
  /** The first account on a fresh instance becomes Admin. */
  isAdmin: boolean;
  /** Which version of the "you may be recorded" text this person accepted, and when. */
  consentVersion: string;
  consentAt: number;
  createdAt: number;
  /** Whether the weekly email digest (counts only, never content) may be sent to this person. Off until they opt in. */
  emailDigest: boolean;
  /** When this account was last considered for a digest, or turned the setting on (epoch ms); `null` or absent: never. */
  lastDigestAt?: number | null;
}

export type Role = 'dm' | 'player';

export interface Campaign {
  id: string;
  name: string;
  /** Markdown, up to CAMPAIGN_DESCRIPTION_MAX characters; empty when the DM has written none. */
  description: string;
  createdAt: number;
  /** The DM's Public/Private switch: while true (Public) the campaign is listed in the directory and takes join
   * requests. Invite links work either way. */
  allowJoin: boolean;
  /** The preset bard that tells this campaign's sessions (BARD_PERSONAS in shared/); the Tavern Bard until chosen. */
  bard: BardId;
}

/** A campaign as the operator sees it in `vtt-admin campaign list`. */
export interface CampaignSummary {
  campaign: Campaign;
  /** Everyone with a seat, the DM included. */
  members: number;
  dmName: string | null;
}

/** Roles are per campaign: one account can be DM in one campaign and a player in another. */
/** What the public invite page may show about a campaign (`GET /api/invites/:code`). */
export interface InvitePreview {
  campaignName: string;
  consentVersion: string;
  /** The campaign's markdown description; empty when there is none. */
  description: string;
  /** The DM's display name, or null while there is no DM (mid-swap). */
  dmName: string | null;
  /** Players in the campaign, not counting the DM. */
  playerCount: number;
}

export interface Membership {
  campaignId: string;
  userId: string;
  role: Role;
  /** The one character this player is currently using in this campaign. */
  activeCharacterId: string | null;
  /**
   * While someone is DM their active character is parked here, not deleted, so swapping back
   * restores it (one-shot campaigns rotate the DM every session).
   */
  suspendedCharacterId: string | null;
  joinedAt: number;
}

export interface Character {
  id: string;
  userId: string;
  campaignId: string;
  name: string;
  className: string | null;
  race: string | null;
  level: number | null;
  avatarUrl: string | null;
  /** The public D&D Beyond URL it was imported from, if any. */
  sourceUrl: string | null;
  /** When the D&D Beyond link was last read successfully (epoch ms). */
  syncedAt: number | null;
  /** The D&D Beyond portrait address last imported; the portrait is only replaced when this changes. */
  sourceAvatar: string | null;
  /** At-a-glance numbers worked out from the D&D Beyond sheet (ability scores, max HP, AC, passive perception). */
  sheet: CharacterSheet | null;
}

/** Shared with the D&D Beyond reader; calculated by us, so the app labels them as such. */
export type CharacterSheet = import('@vtt-chat-app/ddb').DdbSheet;

/** A long-lived, remotely revocable sign-in on one device. Only a hash of the secret is stored. */
export interface Session {
  id: string;
  userId: string;
  tokenHash: string;
  deviceLabel: string | null;
  /** Parsed from the sign-in request's User-Agent (deviceInfo.ts); null when it could not be told. */
  deviceOs: string | null;
  deviceBrowser: string | null;
  deviceKind: string | null;
  createdAt: number;
  /** Updated by the client's periodic ping. */
  lastSeenAt: number;
  revokedAt: number | null;
}

/** One code the DM shares with the whole group: multi-use, but it expires. */
export interface Invite {
  id: string;
  campaignId: string;
  codeHash: string;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  uses: number;
  revokedAt: number | null;
}

export type MagicLinkPurpose = 'signin' | 'reset' | 'link';

export interface MagicLink {
  id: string;
  email: string;
  purpose: MagicLinkPurpose;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

/** A desktop app waiting for a signed-in browser to approve it (docs/architecture/APP-SIGN-IN.md). */
export interface DeviceRequest {
  id: string;
  /** Hash of the normalised user code the person types in the browser. */
  userCodeHash: string;
  /** Hash of the secret only the polling app knows. */
  pollSecretHash: string;
  deviceLabel: string | null;
  requestIp: string | null;
  /** The app's User-Agent, kept until the request is approved and becomes the session's device details. */
  userAgent: string | null;
  createdAt: number;
  expiresAt: number;
  approvedUserId: string | null;
  deliveredAt: number | null;
}

/** One line of table chat. `recipientId` set = a whisper, private to sender and recipient. */
export interface ChatMessage {
  id: string;
  campaignId: string;
  senderId: string | null;
  senderName: string;
  recipientId: string | null;
  text: string;
  at: number;
  /** In character (`chat`, the default), `say`, `do`, or `ooc` (never recorded). Whispers are always `chat`. A `notice` is written by the server about the table (voice groups); it has no sender. */
  kind: ChatKind | 'notice';
  /** The language of a `say` line: a key from the shared language table. Only with kind `say`. */
  lang?: string;
  /** The DM speaking as an NPC: shown instead of their own name. Only the DM can set it. */
  speaker?: string;
  /** A handout card the whisper carries (protocol 7: the welcome). Snapshotted, so it outlives the handout. */
  card?: WhisperCard;
  /** The welcome whisper: hidden from its sender (the DM), who has the welcome screen's count instead. */
  welcome?: boolean;
}

/** A handout card inside a whisper: what the chat draws, and what it still says after the handout is deleted. */
export interface WhisperCard {
  handoutId: string;
  title: string;
  kind: 'image' | 'map' | 'pdf' | 'text';
  excerpt: string;
}

export type CampaignCreation = 'closed' | 'open';

export type SignupRequestsSetting = 'on' | 'off';
export type AudioPurgeOnNextSessionSetting = 'on' | 'off';

export type CampaignDirectorySetting = 'on' | 'off';
export type UsageCountersSetting = 'on' | 'off';

export type JoinRequestStatus = 'pending' | 'approved' | 'declined' | 'withdrawn';

/** Someone's ask to join a campaign; the campaign's current DM decides. */
export interface JoinRequest {
  id: string;
  campaignId: string;
  userId: string;
  /** Up to 280 characters, control and bidirectional characters stripped. */
  message: string;
  status: JoinRequestStatus;
  createdAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
}

/** What the directory may show of a campaign: never a member's name beyond the DM's. */
export interface OpenCampaign {
  id: string;
  name: string;
  dmName: string;
  playerCount: number;
}

export type SignupRequestStatus = 'pending' | 'approved' | 'rejected';

/** A visitor's request for an account; the operator approves or rejects it in the Admin CLI. */
export interface SignupRequest {
  id: string;
  /** Normalised (trimmed, lowercase). */
  email: string;
  displayName: string;
  message: string;
  status: SignupRequestStatus;
  createdAt: number;
  decidedAt: number | null;
}

/** Instance-wide settings; the Admin and the CLI change them. */
export interface InstanceSettings {
  /** `closed`: only the Admin creates campaigns. `open`: anyone, including players. */
  campaignCreation: CampaignCreation;
  /** `on`: visitors may ask for an account (the operator approves in the CLI). Off by default. */
  signupRequests: SignupRequestsSetting;
  /** `on`: campaigns whose DM allows it are listed to every signed-in account. `off`: invites only. */
  campaignDirectory: CampaignDirectorySetting;
  /**
   * `on`: the server counts, per day and campaign, how often features are used and by how many people (never who or
   * what). For the operator alone, read with `vtt-admin usage`. Off by default.
   */
  usageCounters: UsageCountersSetting;
  /**
   * `on`: when a recording starts, the raw audio of that campaign's earlier, fully processed recordings
   * is purged (the text stays). Off by default.
   */
  audioPurgeOnNextSession: AudioPurgeOnNextSessionSetting;
  /** A device unseen for this long must sign in again. */
  offlineLimitDays: number;
  inviteExpiryDays: number;
  /**
   * How many tables may be recording at the same time on this server (default 2; 0 = no limit). Only the start of a
   * recording is refused past it: chat, voice and processing are unaffected. Processing stays one job at a time.
   */
  maxRecordingTables: number;
  /** When walked-away players are let go and forgotten recordings pause or stop (0.8.1). */
  table: TableRules;
  /** The current "you may be recorded" text version; a change re-prompts at next sign-in. */
  consentVersion: string;
  /** Where Whisper and the LLM run, and what happens when a remote is unreachable. */
  ai: AiSettings;
}
