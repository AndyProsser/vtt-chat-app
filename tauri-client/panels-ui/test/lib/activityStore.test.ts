import { beforeEach, describe, expect, it } from 'vitest';

import { useActivityStore } from '../../src/lib/activityStore.js';
import type { CampaignSummary } from '../../src/types/index.js';

const table = (id: string, unreadChat?: number, unreadWhispers?: number) =>
  ({ id, name: id, role: 'player', unreadChat, unreadWhispers }) as CampaignSummary;

beforeEach(() => {
  localStorage.clear();
  useActivityStore.setState({ activity: {}, level: 'default' });
});

describe('the activity store', () => {
  it('is seeded from the table list, and an older server counts as nothing', () => {
    useActivityStore.getState().seed([table('a', 4, 1), table('b')]);
    expect(useActivityStore.getState().activity).toEqual({
      a: { chat: 4, whispers: 1, recording: false },
      b: { chat: 0, whispers: 0, recording: false },
    });
  });
  it('counts live events, and a fresh list keeps a live recording dot but takes the server’s counts', () => {
    const s = useActivityStore.getState();
    s.seed([table('a', 0, 0)]);
    s.bump('a', 'chat');
    s.bump('a', 'recording');
    expect(useActivityStore.getState().activity['a']).toEqual({
      chat: 1,
      whispers: 0,
      recording: true,
    });
    s.seed([table('a', 5, 2)]);
    expect(useActivityStore.getState().activity['a']).toEqual({
      chat: 5,
      whispers: 2,
      recording: true,
    });
  });
  it('clears a table when it is read, and forgets a table that left the list', () => {
    const s = useActivityStore.getState();
    s.seed([table('a', 3, 1), table('b', 2, 0)]);
    s.clear('a');
    expect(useActivityStore.getState().activity['a']).toEqual({
      chat: 0,
      whispers: 0,
      recording: false,
    });
    s.seed([table('b', 2, 0)]);
    expect(useActivityStore.getState().activity['a']).toBeUndefined();
  });
  it('keeps the notification level on this device', () => {
    useActivityStore.getState().setLevel('own');
    expect(localStorage.getItem('vtt.activityLevel')).toBe('own');
    expect(useActivityStore.getState().level).toBe('own');
  });
});
