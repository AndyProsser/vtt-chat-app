import { describe, expect, it } from 'vitest';

import { switchCampaign, type SwitchDeps } from '../../src/lib/campaignSwitch.js';

function fake(opts: { online: boolean; before: string | null; after: string | null }) {
  const calls: string[] = [];
  let current = opts.before;
  const deps: SwitchDeps = {
    isOnline: () => opts.online,
    currentCampaign: () => Promise.resolve(current),
    closeAllPanels: () => (calls.push('close'), Promise.resolve()),
    muteMic: () => (calls.push('mute'), Promise.resolve()),
    joinVoice: () => (calls.push('join'), Promise.resolve()),
  };
  const action = () => {
    calls.push('action');
    current = opts.after;
    return Promise.resolve();
  };
  return { deps, action, calls };
}

describe('switchCampaign', () => {
  it('closes the panels, mutes the mic and joins the new room, in that order, when online', async () => {
    const t = fake({ online: true, before: 'a', after: 'b' });
    expect(await switchCampaign(t.action, t.deps)).toBe(true);
    expect(t.calls).toEqual(['action', 'close', 'mute', 'join']);
  });
  it('only closes the panels when the person was not in voice', async () => {
    const t = fake({ online: false, before: 'a', after: 'b' });
    expect(await switchCampaign(t.action, t.deps)).toBe(true);
    expect(t.calls).toEqual(['action', 'close']);
  });
  it('touches nothing when the campaign did not change', async () => {
    const t = fake({ online: true, before: 'a', after: 'a' });
    expect(await switchCampaign(t.action, t.deps)).toBe(false);
    expect(t.calls).toEqual(['action']);
  });
  it('does not join voice when the person ended up in no campaign', async () => {
    const t = fake({ online: true, before: 'a', after: null });
    await switchCampaign(t.action, t.deps);
    expect(t.calls).toEqual(['action', 'close']);
  });
});
