const NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** `DIGEST_DAY`: a day name (`friday`, `fri`) or a number 0 (Sunday) to 6. Anything else is Friday. */
export function parseDay(value: string | undefined): number {
  const v = (value ?? '').trim().toLowerCase();
  const byName = NAMES.indexOf(v.slice(0, 3));
  if (v.length >= 3 && byName >= 0) return byName;
  return /^[0-6]$/.test(v) ? Number(v) : 5;
}

/** `DIGEST_HOUR`: 0 to 23, else 8. */
export function parseHour(value: string | undefined): number {
  const n = Number(value);
  return value !== undefined && value.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 23
    ? n
    : 8;
}

/**
 * The most recent time the digest was due (`day` at `hour`, the server's local time) that is not after `now`.
 * An account whose last digest is older than this slot is owed one.
 */
export function lastSlot(now: number, day: number, hour: number): number {
  const d = new Date(now);
  const slot = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, 0, 0, 0);
  slot.setDate(slot.getDate() - ((d.getDay() - day + 7) % 7));
  if (slot.getTime() > now) slot.setDate(slot.getDate() - 7);
  return slot.getTime();
}
