/** How many recently played sounds the panel remembers (Andy, 2026-12-01). */
export const MAX_RECENT = 20;

/** Puts `soundId` first, drops an earlier copy, and keeps the newest `MAX_RECENT`. */
export function pushRecent(recent: readonly string[], soundId: string): string[] {
  return [soundId, ...recent.filter((id) => id !== soundId)].slice(0, MAX_RECENT);
}

/** Reads what was saved; anything damaged or foreign is an empty list. */
export function parseRecent(raw: string | null): string[] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : undefined;
    return Array.isArray(value) && value.every((v) => typeof v === 'string')
      ? (value as string[]).slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}
