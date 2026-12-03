/** What a count badge says: the number up to nine, `9+` above that, and nothing for zero. Keep in step with the desktop app's `badgeText`. */
export function badgeText(count: number | undefined): string | undefined {
  if (count === undefined || count <= 0) return undefined;
  return count > 9 ? '9+' : String(count);
}
