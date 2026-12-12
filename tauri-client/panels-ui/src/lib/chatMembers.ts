import type { Member } from '../types/index.js';

/**
 * What chat lines and table cards read of the people at the table: who they are, their role, their name and picture,
 * and their character's name and picture. Not whether they are online, in voice or muted, which change all evening.
 *
 * The chat selects this key, a plain string, so a mute, an "away" or someone joining voice does not redraw up to a
 * thousand chat lines (2026-12-12 review): Zustand compares the key by value and the chat stays put.
 */
export function chatMembersKey(members: readonly Member[]): string {
  return JSON.stringify(
    members.map((m) => [
      m.userId,
      m.role,
      m.displayName,
      m.avatarUrl ?? null,
      m.character?.name ?? null,
      m.character?.avatarUrl ?? null,
    ]),
  );
}
