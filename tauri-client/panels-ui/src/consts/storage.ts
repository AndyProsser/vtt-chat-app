/**
 * Every key the panels keep in `localStorage`, in one place. They are all per-device choices (never sent to the
 * server), and one namespace, `vtt.`, so a collision between two features shows up here instead of as a mystery.
 */
export const STORAGE_KEYS = {
  theme: 'vtt.theme',
  /** Hear your own effects on this device's speakers while you play them (the DM's soundboard). */
  monitorEffects: 'vtt.monitorEffects',
  soundLevels: 'vtt.soundLevels',
  activeScene: 'vtt.activeScene',
  /** Open every screen in a window of its own instead of dropping down. */
  alwaysPopout: 'vtt.alwaysPopout',
  /** Which Party inventory tab another panel asked to open. */
  inventoryTab: 'vtt.inventory.tab',
  /** A place Recall asked another window to open at: a PDF page, a transcript time, a notes attachment. */
  viewRequest: 'vtt.view.request',
  /** Which DM Notes heading Recall asked the Campaign window to open at. */
  notesHeading: 'vtt.notes.heading',
  /** What `/recall <words>` asked the Recall window to search for. */
  recallQuery: 'vtt.recall.query',
  /** The Players panel: connection graphs or numbers. */
  linkView: 'vtt.linkView',
  /** What other tables show in the switcher: none, own (whispers to you) or default (all chat). */
  activityLevel: 'vtt.activityLevel',
} as const;

/** The soundboard favourites of one campaign, per kind of pin (`vtt.<kind>.<campaign>`). */
export const pinsKey = (kind: string, campaignId: string): string => `vtt.${kind}.${campaignId}`;

/** The recently played sounds of one campaign. */
export const recentSoundsKey = (campaignId: string): string => `vtt.recent.${campaignId}`;
