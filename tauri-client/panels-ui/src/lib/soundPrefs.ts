/** An account's soundboard favourites and the sounds on number keys 1 to 5 (`/api/soundboard/prefs`). */
export interface SoundPrefs {
  favourites: string[];
  hotSlots: Record<'1' | '2' | '3' | '4' | '5', string | null>;
}

export const emptyPrefs = (): SoundPrefs => ({
  favourites: [],
  hotSlots: { '1': null, '2': null, '3': null, '4': null, '5': null },
});

/** The server's answer as prefs, or `undefined` when it is not the shape we expect (an older server, a bad reply). */
export function readPrefs(raw: unknown): SoundPrefs | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as { favourites?: unknown; hotSlots?: unknown };
  if (!Array.isArray(r.favourites) || !r.favourites.every((f) => typeof f === 'string')) {
    return undefined;
  }
  const slots = emptyPrefs().hotSlots;
  if (typeof r.hotSlots === 'object' && r.hotSlots !== null) {
    for (const key of Object.keys(slots) as (keyof typeof slots)[]) {
      const v = (r.hotSlots as Record<string, unknown>)[key];
      slots[key] = typeof v === 'string' ? v : null;
    }
  }
  return { favourites: r.favourites as string[], hotSlots: slots };
}

/**
 * Which pins to show. The server's list is the truth once this account has used it; before that an empty list
 * means "never saved", so this machine's old per-campaign pins (or the defaults) stand, and the old pins are
 * uploaded once so they follow the account from then on.
 */
export function chooseFavourites(input: {
  server: SoundPrefs | undefined;
  /** Whether this machine has already seen the server hold favourites (or saved some). */
  synced: boolean;
  local: string[] | undefined;
  fallback: string[];
}): { pins: string[]; upload: boolean } {
  const { server, synced, local, fallback } = input;
  if (server && (server.favourites.length > 0 || synced)) {
    return { pins: server.favourites, upload: false };
  }
  if (local && local.length > 0) return { pins: local, upload: server !== undefined };
  return { pins: fallback, upload: false };
}
