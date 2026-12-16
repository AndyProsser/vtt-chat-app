/**
 * Whether a server's version is `min` or newer. A patch may add REST routes, so an app can meet a server on its own
 * minor that does not serve a feature yet: gate the feature's UI on this. A dev or rc build of X.Y.Z counts as X.Y.Z
 * (it is where X.Y.Z's routes first appear); a version that is unknown or unreadable counts as too old.
 */
export function serverAtLeast(
  server: string | null | undefined,
  min: `${number}.${number}.${number}`,
): boolean {
  const parse = (v: string | null | undefined) =>
    /^(\d+)\.(\d+)\.(\d+)(?:[-+]|$)/
      .exec(v?.trim() ?? '')
      ?.slice(1)
      .map(Number);
  const have = parse(server);
  const want = parse(min);
  if (!have || !want) return false;
  for (let i = 0; i < 3; i++) if (have[i] !== want[i]) return have[i]! > want[i]!;
  return true;
}
