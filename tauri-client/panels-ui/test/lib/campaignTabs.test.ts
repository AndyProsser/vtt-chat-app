import { describe, expect, it } from 'vitest';

import { campaignTabsFor, normalizeCampaignTab } from '../../src/lib/campaignTabs.js';

const ids = (dm: boolean) => campaignTabsFor(dm).map((t) => t.id);

describe('campaign tabs', () => {
  it('shows a player General, Characters and Sessions', () => {
    expect(ids(false)).toEqual(['general', 'characters', 'sessions']);
  });
  it('shows the DM General, Sessions, Manage, Notes and Glossary, and no Characters', () => {
    expect(ids(true)).toEqual(['general', 'sessions', 'manage', 'notes', 'glossary']);
  });
  it('lands a tab the person cannot see, or an unknown one, on General', () => {
    expect(normalizeCampaignTab('notes', false)).toBe('general');
    expect(normalizeCampaignTab('characters', true)).toBe('general');
    expect(normalizeCampaignTab(undefined, true)).toBe('general');
    expect(normalizeCampaignTab('manage', true)).toBe('manage');
  });
});
