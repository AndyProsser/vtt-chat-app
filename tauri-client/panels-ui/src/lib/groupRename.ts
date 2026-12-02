/** The longest group name the server accepts (`party.rename`). */
export const GROUP_NAME_MAX = 60;

/** The name to save: trimmed and cut to the limit, or nothing when it is empty or unchanged. */
export function nextGroupName(current: string, typed: string): string | undefined {
  const next = typed.trim().slice(0, GROUP_NAME_MAX);
  return next !== '' && next !== current ? next : undefined;
}

/** The word on a voice group's pill (and in its tooltip). */
export const GROUP_PILL_WORD = 'SPLIT';

const GROUP_PILL_COLOURS = [
  '#4f9cf0',
  '#b07cf0',
  '#e0719a',
  '#e3a73b',
  '#3fb9b0',
  '#8fc24a',
  '#e0674f',
  '#8a94f0',
] as const;

/** The colour of a group's pill, from the slot the server fixed when the group was made (wraps if ever larger). */
export function groupPillColor(slot: number): string {
  const n = GROUP_PILL_COLOURS.length;
  return GROUP_PILL_COLOURS[((slot % n) + n) % n]!;
}
