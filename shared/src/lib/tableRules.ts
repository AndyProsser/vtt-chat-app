/**
 * When a table lets go of people who have walked away (0.8.1): the operator's timings, in minutes unless named
 * otherwise. **0 turns a rule off.** The server sends them to each app on joining; the app applies the personal
 * ones, the server the recording ones.
 */
export interface TableRules {
  /** After a recording stops, how long before the "Hang up" banner shows (seconds). */
  hangupBannerSeconds: number;
  /** Nobody has spoken since a recording stopped. */
  quietAfterStopMinutes: number;
  /** Alone in the voice room. */
  aloneMinutes: number;
  /** Nobody has spoken at all. */
  quietMinutes: number;
  /** Automatically Away. */
  awayMinutes: number;
  /** "Still there?" after a recording stopped, even with sound in the room (a forgotten mic near a television). */
  stillThereAfterStopMinutes: number;
  /** "Still there?" on a night with no stop. */
  stillThereMinutes: number;
  /** A capturing recording pauses after this much silence. */
  pauseWhenQuietMinutes: number;
  /** A paused recording stops. */
  stopWhenPausedMinutes: number;
  /** A recording stops, whatever is happening. */
  maxRecordingMinutes: number;
}

export const DEFAULT_TABLE_RULES: TableRules = {
  hangupBannerSeconds: 30,
  quietAfterStopMinutes: 10,
  aloneMinutes: 5,
  quietMinutes: 60,
  awayMinutes: 30,
  stillThereAfterStopMinutes: 120,
  stillThereMinutes: 360,
  pauseWhenQuietMinutes: 30,
  stopWhenPausedMinutes: 60,
  maxRecordingMinutes: 720,
};

/** How long the warning, and the DM's "Hang up everyone", count down. */
export const HANGUP_WARNING_SECONDS = 60;

/** The largest value a rule takes: a week in minutes. */
export const TABLE_RULE_MAX = 10_080;

/** `vtt-admin settings` keys, in the order they are listed. */
export const TABLE_RULE_KEYS = {
  'table.hangup-banner-seconds': 'hangupBannerSeconds',
  'table.quiet-after-stop': 'quietAfterStopMinutes',
  'table.alone': 'aloneMinutes',
  'table.quiet': 'quietMinutes',
  'table.away': 'awayMinutes',
  'table.still-there-after-stop': 'stillThereAfterStopMinutes',
  'table.still-there': 'stillThereMinutes',
  'recording.pause-when-quiet': 'pauseWhenQuietMinutes',
  'recording.stop-when-paused': 'stopWhenPausedMinutes',
  'recording.max-length': 'maxRecordingMinutes',
} as const satisfies Record<string, keyof TableRules>;

/** Stored JSON (or nothing) as rules: a missing or unusable value keeps its default. */
export function normaliseTableRules(raw: unknown): TableRules {
  const given = (raw ?? {}) as Partial<Record<keyof TableRules, unknown>>;
  const out = { ...DEFAULT_TABLE_RULES };
  for (const key of Object.keys(out) as (keyof TableRules)[]) {
    const v = given[key];
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= TABLE_RULE_MAX) out[key] = v;
  }
  return out;
}
