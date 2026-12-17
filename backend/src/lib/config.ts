import {
  DEFAULT_PORT,
  DEV_LIVEKIT_API_KEY,
  DEV_LIVEKIT_API_SECRET,
  DEV_LIVEKIT_URL,
} from '../consts/index.js';

import { isIP } from 'node:net';

import type { ServerFeatures } from '@vtt-chat-app/shared';

import { UPDATER_PUBLIC_KEY } from '../consts/index.js';
import type { OidcConfig } from './auth/oidc.js';
import { parseDay, parseHour } from './digest/digestSchedule.js';

export interface ClientDownloads {
  windows?: string;
  /** The macOS installer for Apple silicon (M1 and later). */
  macos?: string;
  /** The macOS installer for Intel Macs, offered by the update sync when the release has one. */
  macosIntel?: string;
  linux?: string;
  /** Extra Linux formats, offered by the update sync only. */
  linuxDeb?: string;
  linuxRpm?: string;
}

export interface UpdatesSyncConfig {
  source: 'github' | 'mirror';
  repo: string;
  includeDev: boolean;
  publicUrl: string | undefined;
  publicKey: string;
}

/** Express's `trust proxy`: a number of hops, or addresses/subnets/named ranges to trust. */
export type TrustProxy = number | string[];

export const DEFAULT_TRUST_PROXY: TrustProxy = ['loopback'];

export interface BackendConfig {
  /** The address people reach this server at (`PUBLIC_URL`): emailed links and link previews point at it. */
  publicUrl?: string | undefined;
  port: number;
  /**
   * Which proxies may tell the backend the client's address (`X-Forwarded-For`), used by the per-IP
   * rate limits and the address shown when approving a device. `TRUST_PROXY`, default `loopback`
   * (Caddy on the same host). Under Docker Compose, Caddy reaches the backend over the bridge network,
   * so it needs `loopback, uniquelocal`. Optional so tests and tools can omit it.
   */
  trustProxy?: TrustProxy;
  liveKitUrl: string;
  liveKitApiKey: string;
  liveKitApiSecret: string;
  /** Postgres connection string. Unset: in-memory state, lost on restart (dev only). */
  databaseUrl: string | undefined;
  /** Valkey/Redis URL for the replay buffer. Unset: in-memory, so a restart sends every client a snapshot. */
  valkeyUrl: string | undefined;
  /**
   * Directory LiveKit Egress writes recordings into, as Egress sees it (shared with the records
   * worker). Setting it switches audio capture on; unset, recording is only a state flag.
   */
  recordingsDir: string | undefined;
  /** What this server runs, told to every app in `GET /api/version` (protocol 7). Optional so tests can omit it. */
  features?: ServerFeatures;
  /**
   * How long the DM (or everyone) may be disconnected during a recording before something happens: after
   * this long without the DM, any player may pause, resume or stop it; after this long with nobody
   * connected, it stops by itself. `RECORDING_GRACE_SECONDS`, default 30.
   */
  recordingGraceSeconds: number;
  /**
   * Testing only: also save the DM's soundboard track as its own private file (never transcribed).
   * Off by default, because effects are deliberately not part of the session record.
   */
  recordSoundboard: boolean;
  /** Seed the shared starter sounds at start-up (on by default; `STARTER_SOUNDS=0` turns it off). */
  starterSounds: boolean;
  /** Which table cues go into a recording's metadata (names and ids only, never audio). Default: scene changes only. */
  recordCues: ReadonlySet<CueKind>;
  /** Directory for uploaded files (handouts, soundboard clips). Unset: only text snippets work. */
  mediaDir: string | undefined;
  /** The server's own Ollama, for Recall's search and live indexing (0.8.0). Unreachable: Recall falls back to words. */
  ollamaUrl: string;
  /**
   * The largest single file the DM may attach to their notes, in bytes (`GM_NOTES_MAX_MB`, default 100).
   * A technical ceiling so one upload cannot fill the disk, in the operator's hands (Stage 11 item 5): the product
   * puts no limit on notes or attachments. Pictures and PDFs only; the campaign's overall file quota still applies.
   */
  gmNotesMaxBytes: number;
  /** Days an archived Lore Import source is kept before it is deleted (`LORE_ARCHIVE_DAYS`, default 30; 0 keeps it until the DM deletes it). */
  loreArchiveDays?: number;
  /** Built join page (`web/dist`). Unset: no browser pages are served and invites are API-only. */
  webDir: string | undefined;
  /** Built status page (`status/dist`), served at `/status`. Unset: only `/api/status` (the data) exists. */
  statusDir: string | undefined;
  /**
   * The built help files (`help/dist`: the Player, DM and Operator guides as Markdown, and their pictures), served at
   * `/help` for both apps to draw. Unset: no help files, and the apps say the server has none. Nothing in them is secret.
   */
  helpDir?: string | undefined;
  /**
   * Directory of client updates (`latest.json` plus the signed installers), served at `/updates`.
   * Unset: no update endpoint, and tray apps pointed at this server simply find no update.
   */
  updatesDir?: string | undefined;
  /**
   * Keep `/updates` in step with GitHub releases on its own (`UPDATES_SOURCE=github|mirror`; needs `UPDATES_DIR`).
   * `github`: players download from GitHub. `mirror`: this server downloads, verifies and serves the installers.
   * Unset: only what `vtt-admin updates publish` put there. Design: docs/architecture/VERSIONING-AND-DEPLOYMENT.md.
   */
  updatesSync?: UpdatesSyncConfig | undefined;
  /** Where players download the tray app, per platform. Shown on the join page; all optional. */
  clientDownloads: ClientDownloads;
  /** LiveKit's HTTP API as the backend reaches it (room and Egress calls). */
  liveKitApiUrl: string;
  /**
   * Optional D&D Beyond character sync (`DDB_SYNC=1`). Off by default because it contacts a third
   * party; `DDB_SYNC_HOURS` is how stale a linked character may get before the timer refreshes it.
   */
  /** Outbound mail for magic links (`SMTP_URL`, e.g. smtps://user:pass@mail.example.com:465, plus `MAIL_FROM`; also needs `PUBLIC_URL`, which the emailed links point at). Unset: the Admin CLI issues codes. */
  /** Optional single sign-on (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, and `PUBLIC_URL` for the redirect). */
  oidc: OidcConfig | undefined;
  smtp: { url: string; from: string; publicUrl: string } | undefined;
  /** The weekly digest's day (0 is Sunday) and hour, in the server's time zone (`DIGEST_DAY`, default Friday; `DIGEST_HOUR`, default 8). Only used with `SMTP_URL`. */
  digest: { day: number; hour: number };
  ddbSync: { enabled: boolean; intervalHours: number };
  /**
   * Server dev mode (`DEV_MODE=1`). Today it lets a DM delete a session of any length; the desktop app must also
   * have "Include dev builds" on to show the button. Off by default: the operator has the final say.
   */
  devMode: boolean;
}

/**
 * Reads config from env vars, falling back to `livekit-server --dev`'s defaults for local
 * development. The dev LiveKit key/secret are public defaults — a deployed instance must set its
 * own (see ROADMAP Stage 3, which also adds session secrets once accounts exist).
 */
/**
 * What this server runs. `FEATURE_AI` and `FEATURE_RECORDING` (`true` or `false`) say so; unset, an install that
 * has a recordings directory stays "AI and recording" with no action from the operator, and one without stays
 * plain. Recording without AI is not offered. The bridge and the player map have no switch until they are built.
 */
export function featuresFromEnv(env: NodeJS.ProcessEnv): ServerFeatures {
  const flag = (value: string | undefined): boolean | undefined =>
    value === 'true' ? true : value === 'false' ? false : undefined;
  const recordsHere = Boolean(env.RECORDINGS_DIR);
  const ai = flag(env.FEATURE_AI) ?? recordsHere;
  const recording = ai && (flag(env.FEATURE_RECORDING) ?? recordsHere);
  return { ai, recording, bridge: false, playerMap: false };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BackendConfig {
  // Emailed links need an address to point at; without one the mail would carry nothing to click.
  if (env.SMTP_URL && !env.PUBLIC_URL) {
    throw new Error('SMTP_URL needs PUBLIC_URL: emailed links must point somewhere');
  }
  const proxy = parseTrustProxy(env.TRUST_PROXY);
  if (proxy.error) console.warn(`[backend] ${proxy.error}`);
  return {
    port: env.PORT ? Number(env.PORT) : DEFAULT_PORT,
    trustProxy: proxy.value,
    liveKitUrl: env.LIVEKIT_URL ?? DEV_LIVEKIT_URL,
    liveKitApiKey: env.LIVEKIT_API_KEY ?? DEV_LIVEKIT_API_KEY,
    liveKitApiSecret: env.LIVEKIT_API_SECRET ?? DEV_LIVEKIT_API_SECRET,
    databaseUrl: env.DATABASE_URL || undefined,
    valkeyUrl: env.VALKEY_URL || undefined,
    recordingsDir: env.RECORDINGS_DIR || undefined,
    features: featuresFromEnv(env),
    recordingGraceSeconds: graceSeconds(env.RECORDING_GRACE_SECONDS),
    recordSoundboard: env.RECORD_SOUNDBOARD === '1',
    starterSounds: env.STARTER_SOUNDS !== '0',
    recordCues: parseRecordCues(env.RECORD_CUES),
    mediaDir: env.MEDIA_DIR || undefined,
    ollamaUrl: env.OLLAMA_URL || 'http://127.0.0.1:11434',
    gmNotesMaxBytes: megabytes(env.GM_NOTES_MAX_MB, 100),
    loreArchiveDays: wholeDays(env.LORE_ARCHIVE_DAYS, 30),
    webDir: env.WEB_DIR || undefined,
    statusDir: env.STATUS_DIR || undefined,
    helpDir: env.HELP_DIR || undefined,
    updatesDir: env.UPDATES_DIR || undefined,
    updatesSync: updatesSync(env),
    clientDownloads: {
      ...(env.CLIENT_URL_WINDOWS ? { windows: env.CLIENT_URL_WINDOWS } : {}),
      ...(env.CLIENT_URL_MACOS ? { macos: env.CLIENT_URL_MACOS } : {}),
      ...(env.CLIENT_URL_MACOS_INTEL ? { macosIntel: env.CLIENT_URL_MACOS_INTEL } : {}),
      ...(env.CLIENT_URL_LINUX ? { linux: env.CLIENT_URL_LINUX } : {}),
    },
    oidc:
      env.OIDC_ISSUER && env.OIDC_CLIENT_ID && env.OIDC_CLIENT_SECRET && env.PUBLIC_URL
        ? {
            issuer: env.OIDC_ISSUER,
            clientId: env.OIDC_CLIENT_ID,
            clientSecret: env.OIDC_CLIENT_SECRET,
            redirectUri: `${env.PUBLIC_URL.replace(/\/$/, '')}/api/auth/oidc/callback`,
          }
        : undefined,
    publicUrl: env.PUBLIC_URL || undefined,
    smtp: env.SMTP_URL
      ? {
          url: env.SMTP_URL,
          from: env.MAIL_FROM ?? 'VTT Chat <no-reply@localhost>',
          publicUrl: env.PUBLIC_URL ?? '',
        }
      : undefined,
    digest: { day: parseDay(env.DIGEST_DAY), hour: parseHour(env.DIGEST_HOUR) },
    devMode: env.DEV_MODE === '1' || env.DEV_MODE === 'true',
    ddbSync: {
      enabled: env.DDB_SYNC === '1' || env.DDB_SYNC === 'true',
      intervalHours: env.DDB_SYNC_HOURS ? Math.max(1, Number(env.DDB_SYNC_HOURS) || 12) : 12,
    },
    liveKitApiUrl:
      env.LIVEKIT_API_URL ??
      env.LIVEKIT_HEALTH_URL ??
      (env.LIVEKIT_URL ?? DEV_LIVEKIT_URL).replace(/^ws/, 'http'),
  };
}

const NAMED_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isAddressOrSubnet(entry: string): boolean {
  if (NAMED_RANGES.has(entry)) return true;
  const [address, prefix, extra] = entry.split('/');
  if (extra !== undefined || !address) return false;
  const family = isIP(address);
  if (family === 0) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (family === 4 ? 32 : 128);
}

/**
 * `TRUST_PROXY`: unset or empty means `loopback`; a whole number is a count of proxy hops; otherwise
 * a comma-separated list of `loopback`, `linklocal`, `uniquelocal`, IP addresses or CIDR subnets.
 * Anything else (including `true`, which would trust every client's own `X-Forwarded-For`) falls back
 * to `loopback` and returns an error to log, so a typo can never widen trust.
 */
export function parseTrustProxy(raw: string | undefined): { value: TrustProxy; error?: string } {
  const text = raw?.trim() ?? '';
  if (text === '') return { value: DEFAULT_TRUST_PROXY };
  if (/^\d+$/.test(text)) return { value: Number(text) };
  const entries = text.split(',').map((e) => e.trim().toLowerCase());
  if (entries.every((e) => e !== '' && isAddressOrSubnet(e))) return { value: entries };
  return {
    value: DEFAULT_TRUST_PROXY,
    error: `TRUST_PROXY "${text}" is not a hop count or a list of loopback, linklocal, uniquelocal, addresses or subnets; using loopback`,
  };
}

/** The recording grace period: whole seconds from 5 to 3600, 30 when unset or unreadable. */
export function graceSeconds(raw: string | undefined): number {
  const n = Number(raw);
  if (raw === undefined || raw === '' || !Number.isFinite(n)) return 30;
  return Math.min(3600, Math.max(5, Math.round(n)));
}

function updatesSync(env: NodeJS.ProcessEnv): UpdatesSyncConfig | undefined {
  const source = env.UPDATES_SOURCE;
  if (!env.UPDATES_DIR || (source !== 'github' && source !== 'mirror')) return undefined;
  return {
    source,
    repo: env.UPDATES_GITHUB_REPO || 'AndyProsser/vtt-chat-app',
    includeDev: ['1', 'true'].includes(
      (env.UPDATES_INCLUDE_DEV || env.DEV_MODE || '').trim().toLowerCase(),
    ),
    publicUrl: env.PUBLIC_URL || undefined,
    publicKey: env.UPDATER_PUBLIC_KEY || UPDATER_PUBLIC_KEY,
  };
}

/** The table cues that can be noted in a recording's metadata. */
export type CueKind = 'scene' | 'voice' | 'groups' | 'sounds';
const CUE_KINDS: readonly CueKind[] = ['scene', 'voice', 'groups', 'sounds'];

/**
 * `RECORD_CUES`: a comma-separated list of `scene`, `voice` (the DM's character voice), `groups` (party splits and
 * merges) and `sounds` (individual effects and loops, by name), or `all` / `none`. Unset means `scene` only: a scene
 * change is the one cue that starts a chapter. Unknown words are ignored.
 */
export function parseRecordCues(raw: string | undefined): ReadonlySet<CueKind> {
  if (raw === undefined || raw.trim() === '') return new Set<CueKind>(['scene']);
  const words = raw
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (words.includes('none')) return new Set<CueKind>();
  if (words.includes('all')) return new Set<CueKind>(CUE_KINDS);
  return new Set(CUE_KINDS.filter((k) => words.includes(k)));
}

/** A size in whole megabytes from the environment, as bytes; a missing or unusable value is the default. */
/** A whole number of days, 0 or more; anything else is the default. */
function wholeDays(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== '' && Number.isInteger(n) && n >= 0 ? n : fallback;
}

function megabytes(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return (Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback) * 1024 * 1024;
}
