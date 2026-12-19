import { DEFAULT_TABLE_RULES } from '@vtt-chat-app/shared';
import { DEFAULT_AI_SETTINGS } from '@vtt-chat-app/shared';

// Limits the apps show too: defined once in `shared/src/consts/limits.ts`, re-exported so server code keeps one import.
export {
  MAX_BOARD_BUTTONS,
  MAX_HANDOUT_IMAGES,
  MAX_JOIN_MESSAGE,
  MAX_SCENE_LAYERS,
  MAX_SOUND_BYTES,
  MAX_TEXT_HANDOUT_CHARS,
  WELCOME_NOTE_MAX,
} from '@vtt-chat-app/shared';

import type { InstanceSettings } from '../types/index.js';

export const DEFAULT_PORT = 4000;

/** Matches `livekit-server --dev`'s printed defaults — see DEVELOPING.md. */
export const DEV_LIVEKIT_URL = 'ws://127.0.0.1:7880';
export const DEV_LIVEKIT_API_KEY = 'devkey';
export const DEV_LIVEKIT_API_SECRET = 'secret';

/**
 * Starting values for a fresh instance. Andy decided the 30-day offline limit (2026-11-05); the
 * invite expiry and magic-link lifetime are assumptions pending his say-so. All are overridable
 * through the Admin CLI.
 */
export const DEFAULT_INSTANCE_SETTINGS: InstanceSettings = {
  campaignCreation: 'closed',
  signupRequests: 'off',
  campaignDirectory: 'on',
  usageCounters: 'off',
  audioPurgeOnNextSession: 'off',
  offlineLimitDays: 30,
  inviteExpiryDays: 7,
  maxRecordingTables: 2,
  table: DEFAULT_TABLE_RULES,
  consentVersion: '1',
  ai: DEFAULT_AI_SETTINGS,
};

/** Open sign-up requests kept at once; beyond this new ones are refused so a flood cannot fill the table. */
export const MAX_PENDING_SIGNUP_REQUESTS = 200;

/** Chat history kept per campaign (whispers included); older lines are pruned. Bounded retention. */
export const CHAT_RETENTION_MESSAGES = 5000;

/** Public chat lines a snapshot carries; older ones are paged in with `GET /chat?before=`. */
export const SNAPSHOT_CHAT_LINES = 50;

/** One uploaded handout image/PDF. */
/** A portrait, after the app has shrunk it (a 256-pixel square is a few kilobytes). */
export const MAX_AVATAR_BYTES = 256 * 1024;
/** The side of the square a picture is shrunk to (the apps do the same for a picture a player picks). */
export const AVATAR_PIXELS = 256;
/** The most we will download for a D&D Beyond portrait before shrinking it (they serve the original upload). */
export const MAX_PORTRAIT_DOWNLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_HANDOUT_BYTES = 10 * 1024 * 1024;
/** A campaign's handout files together; a runaway upload loop cannot fill the media volume. */
export const MAX_CAMPAIGN_HANDOUT_BYTES = 1024 * 1024 * 1024;
/** One account's whole sound library (one clip's limit is shared with the apps: `MAX_SOUND_BYTES`). */
export const MAX_LIBRARY_BYTES = 200 * 1024 * 1024;

/** A campaign's name, 1 to this many characters. */
export const CAMPAIGN_NAME_MAX = 120;
/** A campaign's markdown description, up to this many characters (code points). */
export const CAMPAIGN_DESCRIPTION_MAX = 4000;

/** The link-preview blurb for an invite whose campaign has no description, or whose code is not valid. */
export const OG_FALLBACK_BLURB = 'Join the table on VTT Chat.';

/** The default link-card description for any page that is not an invite. */
export const OG_SITE_BLURB =
  'Voice, chat and session records for tabletop groups. Self-hosted, with a summary of every session.';

export const MAGIC_LINK_TTL_MINUTES = 15;
/** A reset also needs a new password, and mail can be slow: it gets longer than a sign-in link. */
export const RESET_LINK_TTL_MINUTES = 60;
/** A link code is typed into the desktop app by someone already signed in on the web: short-lived. */
export const LINK_CODE_TTL_MINUTES = 5;
/** Speakable: no look-alike characters (no I, L, O, 0, 1). */
export const SHORT_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const SHORT_CODE_LENGTH = 8;
export const MIN_PASSWORD_LENGTH = 10;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;

/** How often linked sheets are read while a recording runs: often enough to catch a low point before a rest. */
export const CHARACTER_READING_INTERVAL_MS = 5 * MINUTE_MS;

/**
 * The updater public key the desktop app trusts (the `pubkey` in `tauri-client/src-tauri/tauri.conf.json`; a test
 * keeps the two equal). The server checks mirrored installers against it before storing them. Override with
 * `UPDATER_PUBLIC_KEY` only for a fork that signs its own builds.
 */
export const UPDATER_PUBLIC_KEY =
  'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDU1RTNGMDc0MjU0OTg1ODkKUldTSmhVa2xkUERqVmRWUXJhazNaQ2IvQjVYQTk0UmRZNnJhUWd0QUNKcDdNWWhacmZia3YrQmsK';

/**
 * Names for the starter campaign made for the first Admin (see `ensureStarterCampaign`). Dry, a
 * little self-deprecating, and no one's trademark; each fits well inside the name limit. The Admin
 * can rename it, so the joke is only ever the starting point.
 */
export const STARTER_CAMPAIGN_NAMES: readonly string[] = [
  'The Mildly Concerning Expedition',
  'Several Goblins Short of a Plan',
  'A Moderate Amount of Dungeon',
  'Taverns and Poor Decisions',
  'The Adequate Adventurers',
  'Quest for Slightly Better Loot',
  'An Unexpected Inconvenience',
  'The Reasonably Priced Apocalypse',
  'Tolerable Heroes of Middling Renown',
  'A Dragon, Allegedly',
  'The Long Walk to a Short Fight',
  'Minor Quests and Major Snacks',
  'The Cursed Spreadsheet of Doom',
  'Rolling for Mild Disappointment',
  'The Fellowship of Roughly Five',
  'Dungeons, Mostly Damp',
  'A Few Unfortunate Skeletons',
  'The Party Has Questions',
  'Heroes Pending Approval',
  'Another Fine Mess in the Crypt',
];

/** Asking to join a campaign (docs/architecture/CAMPAIGN-JOIN-REQUESTS.md). */
export const MAX_OPEN_JOIN_REQUESTS = 5;
/** A declined request may be repeated after this long, so a "no" is not nagged. */
export const JOIN_REPEAT_AFTER_MS = 7 * DAY_MS;
/** The DM still sees a decided request for this long. */
export const JOIN_DECIDED_VISIBLE_MS = 30 * DAY_MS;
