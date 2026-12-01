/** The longest group name the server accepts (`party.rename`). */
export const GROUP_NAME_MAX = 60;

/** The name to save: trimmed and cut to the limit, or nothing when it is empty or unchanged. */
export function nextGroupName(current: string, typed: string): string | undefined {
  const next = typed.trim().slice(0, GROUP_NAME_MAX);
  return next !== '' && next !== current ? next : undefined;
}
