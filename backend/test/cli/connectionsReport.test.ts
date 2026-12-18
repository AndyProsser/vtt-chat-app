import { describe, expect, it } from 'vitest';

import { summarise, timeline } from '../../src/cli/connectionsReport.js';
import type { ConnectionRow } from '../../src/lib/realtime/connectionLogStore.js';

const c = 'c1';
const sample = (at: number, userId: string, rttMs: number, jitterMs: number, lossPct: number) =>
  ({ at, campaignId: c, userId, kind: 'sample', rttMs, jitterMs, lossPct }) as ConnectionRow;
const event = (at: number, userId: string, kind: 'online' | 'offline' | 'voice-in') =>
  ({
    at,
    campaignId: c,
    userId,
    kind,
    rttMs: null,
    jitterMs: null,
    lossPct: null,
  }) as ConnectionRow;

describe('summarising the connection log', () => {
  const rows = [
    event(1, 'sam', 'online'),
    sample(2, 'sam', 40, 4, 0),
    sample(3, 'sam', 600, 80, 12),
    event(4, 'sam', 'offline'),
    event(5, 'sam', 'online'),
    event(6, 'jo', 'online'),
    sample(7, 'jo', 30, 2, 0),
  ];

  it('gives each player a line with their averages, worst values, drops and bad samples', () => {
    const [sam, jo] = summarise(rows);
    expect(sam).toMatchObject({
      userId: 'sam',
      samples: 2,
      bad: 1,
      rttAvg: 320,
      rttMax: 600,
      jitterMax: 80,
      lossMax: 12,
      drops: 1,
      online: true,
      lastSeen: 5,
    });
    expect(jo).toMatchObject({ userId: 'jo', drops: 0, bad: 0, online: true });
  });

  it('puts the player who dropped first, and says offline when the last event was a drop', () => {
    const list = summarise([...rows, event(9, 'jo', 'offline')]);
    expect(list.map((s) => s.userId)).toEqual(['sam', 'jo']);
    expect(list[1]!.online).toBe(false);
    expect(list[1]!.drops).toBe(1);
  });

  it('lists a person’s events and only their bad samples, in order', () => {
    const lines = timeline(rows.filter((r) => r.userId === 'sam'));
    expect(lines.map((l) => l.text)).toEqual([
      'came online',
      'bad link: 600 ms round trip, 80 ms jitter, 12.0% loss',
      'went offline',
      'came online',
    ]);
    expect(lines.map((l) => l.bad)).toEqual([false, true, true, false]);
  });
});
