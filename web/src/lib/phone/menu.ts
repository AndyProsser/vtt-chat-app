export type MenuScreen = 'campaign' | 'characters' | 'requests' | 'welcome' | 'notes' | 'lore';

export interface MenuEntry {
  id: MenuScreen;
  label: string;
  /** A count to show beside the label (join requests waiting). */
  badge?: number;
}

/**
 * The campaign section at the top of the phone menu, in groups with a line between them. Everyone gets the campaign
 * itself; players their characters (the DM plays none). The DM gets the campaign and its invites and requests, then
 * the things they prepare with: notes, the welcome every new player is whispered, and Lore import (on a server with AI).
 */
export function campaignMenu(role: 'dm' | 'player', pending: number, ai = false): MenuEntry[][] {
  if (role === 'player')
    return [
      [
        { id: 'campaign', label: 'Campaign' },
        { id: 'characters', label: 'Characters' },
      ],
    ];
  return [
    [
      { id: 'campaign', label: 'Campaign' },
      { id: 'requests', label: 'Invites & Requests', ...(pending > 0 ? { badge: pending } : {}) },
    ],
    [
      { id: 'notes', label: 'Notes' },
      { id: 'welcome', label: 'Welcome' },
      ...(ai ? [{ id: 'lore' as const, label: 'Lore import' }] : []),
    ],
  ];
}
