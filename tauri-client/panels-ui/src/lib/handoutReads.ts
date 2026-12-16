/** A handout counts as unread when the server says so. An older server sends no flag, so nothing is unread. */
export const isUnreadHandout = (h: { read?: boolean; archived?: boolean }): boolean =>
  h.read === false && h.archived !== true;

/** How many handouts a player has not read; archived ones are theirs to have put away, so they never count. */
export const unreadHandoutCount = (
  list: readonly { read?: boolean; archived?: boolean }[],
): number => list.filter(isUnreadHandout).length;
