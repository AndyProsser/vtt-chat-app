// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { usePhoneStore } from '../../../src/lib/phone/phoneStore.js';
import type { CampaignItem } from '../../../src/types/phone.js';

const table = (id: string, unreadChat = 0, unreadWhispers = 0): CampaignItem => ({
  id,
  name: id,
  role: 'player',
  unreadChat,
  unreadWhispers,
});

beforeEach(() => {
  localStorage.clear();
  usePhoneStore.setState({ campaigns: [], activity: {}, campaignId: undefined, level: 'default' });
});

describe('activity on the other tables, on the phone', () => {
  it('is seeded from the table list, with the table being read always clear', () => {
    usePhoneStore.setState({ campaignId: 'a' });
    usePhoneStore.getState().setCampaigns([table('a', 9, 1), table('b', 3, 1)]);
    expect(usePhoneStore.getState().activity).toEqual({
      a: { chat: 0, whispers: 0, recording: false },
      b: { chat: 3, whispers: 1, recording: false },
    });
  });
  it('counts table.activity frames, and keeps a recording dot through a fresh list', () => {
    const { onFrame, setCampaigns } = usePhoneStore.getState();
    setCampaigns([table('b', 0, 0)]);
    onFrame('table.activity', { campaignId: 'b', kind: 'chat' });
    onFrame('table.activity', { campaignId: 'b', kind: 'whisper' });
    onFrame('table.activity', { campaignId: 'b', kind: 'recording' });
    expect(usePhoneStore.getState().activity['b']).toEqual({
      chat: 1,
      whispers: 1,
      recording: true,
    });
    setCampaigns([table('b', 5, 2)]);
    expect(usePhoneStore.getState().activity['b']).toEqual({
      chat: 5,
      whispers: 2,
      recording: true,
    });
  });
  it('ignores a malformed frame or a kind it does not know', () => {
    const { onFrame, setCampaigns } = usePhoneStore.getState();
    setCampaigns([table('b', 1, 0)]);
    onFrame('table.activity', null);
    onFrame('table.activity', { campaignId: 'b', kind: 'nope' });
    onFrame('table.activity', { kind: 'chat' });
    expect(usePhoneStore.getState().activity['b']).toEqual({
      chat: 1,
      whispers: 0,
      recording: false,
    });
  });
  it('clears a table when it is picked, and keeps the level on this device', () => {
    usePhoneStore.getState().setCampaigns([table('b', 4, 4)]);
    usePhoneStore.getState().pickCampaign('b');
    expect(usePhoneStore.getState().activity['b']).toEqual({
      chat: 0,
      whispers: 0,
      recording: false,
    });
    usePhoneStore.getState().setLevel('none');
    expect(localStorage.getItem('vtt.activityLevel')).toBe('none');
  });
});
