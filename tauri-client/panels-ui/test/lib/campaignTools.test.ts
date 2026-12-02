import { describe, expect, it } from 'vitest';

import { campaignTools, CREATION_CLOSED_REASON } from '../../src/lib/campaignTools.js';

const by = (tools: ReturnType<typeof campaignTools>, id: string) => tools.find((t) => t.id === id);

describe('campaignTools', () => {
  it('offers New campaign when the server allows it, or says nothing about it', () => {
    for (const canCreate of [true, undefined]) {
      const t = by(campaignTools({ isDm: false, canCreate }), 'new');
      expect(t).toMatchObject({ show: true, disabled: false, label: 'New campaign' });
    }
  });

  it('disables New campaign, and says why, when this server keeps creation for its admin', () => {
    const t = by(campaignTools({ isDm: false, canCreate: false }), 'new');
    expect(t?.disabled).toBe(true);
    expect(t?.label).toContain(CREATION_CLOSED_REASON);
  });

  it('shows Invite players only to the DM of the current campaign', () => {
    expect(by(campaignTools({ isDm: true, canCreate: true }), 'invite')?.show).toBe(true);
    expect(by(campaignTools({ isDm: false, canCreate: true }), 'invite')?.show).toBe(false);
  });
});
