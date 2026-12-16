/**
 * Read and unread handouts (protocol 7). The server keeps a mark per player; the list says `read` for each handout.
 * (This is the phone's copy of `tauri-client/panels-ui/src/lib/handoutReads.ts`; keep the two in step.)
 */

/** Unread only when the server says so: an older server sends no flag, and an archived handout never nags. */
export const isUnreadHandout = (h: { read?: boolean; archived?: boolean }): boolean =>
  h.read === false && h.archived !== true;

/** How many handouts a player has not read. */
export const unreadHandoutCount = (
  list: readonly { read?: boolean; archived?: boolean }[],
): number => list.filter(isUnreadHandout).length;
