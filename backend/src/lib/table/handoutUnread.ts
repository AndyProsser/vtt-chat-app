import type { TableStore } from './tableStore.js';

/**
 * How many handouts a player can see and has not read (protocol 7). A handout they archived is theirs to have put
 * away, so it never counts; a draft or someone else's is not theirs. The DM keeps no read state, so callers do not
 * ask for the DM.
 */
export async function countUnreadHandouts(
  table: TableStore,
  campaignId: string,
  userId: string,
): Promise<number> {
  const [visible, marks] = await Promise.all([
    table.listHandouts(campaignId, { userId, isDm: false }),
    table.listHandoutMarks(campaignId, userId),
  ]);
  return visible.filter((h) => {
    const mine = marks.get(h.id);
    return mine?.archived !== true && (mine?.readAt ?? null) === null;
  }).length;
}
