export type MenuScreen = 'campaign' | 'characters' | 'requests' | 'welcome' | 'notes' | 'lore';

export interface MenuEntry {
  id: MenuScreen;
  label: string;
  /** A count to show beside the label (join requests waiting). */
  badge?: number;
}

/**
 * The campaign section at the top of the phone menu, as the desktop's Campaign window shows it: everyone gets the
 * campaign itself; players their characters (the DM plays none); the DM the invites and requests, the welcome every new player is whispered, and the notes.
 */
export function campaignMenu(role: 'dm' | 'player', pending: number, ai = false): MenuEntry[] {
  const entries: MenuEntry[] = [{ id: 'campaign', label: 'Campaign' }];
  if (role === 'player') return [...entries, { id: 'characters', label: 'Characters' }];
  return [
    ...entries,
    ...(ai ? [{ id: 'lore' as const, label: 'Lore import' }] : []),
    { id: 'requests', label: 'Invites & Requests', ...(pending > 0 ? { badge: pending } : {}) },
    { id: 'welcome', label: 'Welcome' },
    { id: 'notes', label: 'Notes' },
  ];
}
