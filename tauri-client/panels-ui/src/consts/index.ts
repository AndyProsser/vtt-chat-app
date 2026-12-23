export const SYNC_EVENT = 'sync:event';
export const ACCOUNT_ERROR_EVENT = 'account:error';
/** Chat kept in a panel, scrolled-back history included; past this the panel stops loading older pages. */
export const CHAT_LIMIT = 1000;
/** Chat lines asked for per scroll-up (and what the snapshot carries). */
export const CHAT_PAGE = 50;
export const PANEL_NAMES = [
  'main',
  'settings',
  'handouts',
  'history',
  'inventory',
  'handout',
  'session',
  'campaign',
  'help',
  'soundboard',
  'recall',
  'lore',
  'map',
] as const;
export type PanelName = (typeof PANEL_NAMES)[number];
/** How often a waiting device sign-in asks the server whether the browser approved it. */
export const DEVICE_POLL_INTERVAL_MS = 2000;
/** The server keeps a request 5 minutes; stop 5 s early, by the client's own clock (skew-proof). */
export const DEVICE_REQUEST_TTL_MS = 5 * 60_000 - 5000;
/** Consecutive failed polls (network blips) tolerated before the sign-in gives up. */
export const DEVICE_POLL_MAX_FAILURES = 5;
/**
 * A burst of live events (a recording starting, several players reconnecting) refreshes a panel's data once, this long
 * after the first of them, instead of once per event (second review, 2026-12-12).
 */
export const REFRESH_COALESCE_MS = 1500;
/** How many handout pictures a window keeps in memory (each is a whole file as a data URL); the oldest go first. */
export const HANDOUT_PICTURE_CACHE = 12;
/** The handouts list shows each picture at most this wide; the small copy is what is kept (handoutPicture.ts). */
export const HANDOUT_THUMB_PX = 480;
/** How many of those small copies a window keeps. */
export const HANDOUT_THUMB_CACHE = 64;
