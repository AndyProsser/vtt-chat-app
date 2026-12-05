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
] as const;
export type PanelName = (typeof PANEL_NAMES)[number];
/** How often a waiting device sign-in asks the server whether the browser approved it. */
export const DEVICE_POLL_INTERVAL_MS = 2000;
/** The server keeps a request 5 minutes; stop 5 s early, by the client's own clock (skew-proof). */
export const DEVICE_REQUEST_TTL_MS = 5 * 60_000 - 5000;
/** Consecutive failed polls (network blips) tolerated before the sign-in gives up. */
export const DEVICE_POLL_MAX_FAILURES = 5;
