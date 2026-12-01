/** The Campaign panel's tabs, in order. Each says who sees it. */
export const CAMPAIGN_TABS = [
  { id: 'general', label: 'General', who: 'all' },
  { id: 'characters', label: 'Characters', who: 'players' },
  { id: 'sessions', label: 'Sessions', who: 'all' },
  { id: 'manage', label: 'Manage', who: 'dm' },
  { id: 'notes', label: 'Notes', who: 'dm' },
  { id: 'glossary', label: 'Glossary', who: 'dm' },
] as const;

export type CampaignTabId = (typeof CAMPAIGN_TABS)[number]['id'];

/** The tabs this person sees: the DM does not play a character here, and players have no notes or controls. */
export function campaignTabsFor(dm: boolean) {
  return CAMPAIGN_TABS.filter((t) => t.who === 'all' || t.who === (dm ? 'dm' : 'players'));
}

/** A stored or requested tab id to one this person can see (anything else lands on General). */
export function normalizeCampaignTab(id: string | null | undefined, dm: boolean): CampaignTabId {
  return campaignTabsFor(dm).find((t) => t.id === id)?.id ?? 'general';
}
