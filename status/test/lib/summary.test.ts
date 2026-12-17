import { describe, expect, it } from 'vitest';

import type { StatusSnapshot } from '../../src/types/index.js';
import { ago, aiPill, headline, loadColor, queuePills, wherePill } from '../../src/lib/summary.js';

const snap = (services: [string, boolean][]): StatusSnapshot => ({
  at: 0,
  ok: services.every(([, ok]) => ok),
  services: services.map(([name, ok]) => ({ name, ok })),
  players: { online: 0 },
  recording: { active: 0 },
  pipeline: null,
  storage: null,
  ai: null,
  load: null,
});

describe('headline', () => {
  it('is calm when all is well, and says what is wrong when not', () => {
    expect(headline(snap([['backend', true]])).tone).toBe('ok');
    expect(
      headline(
        snap([
          ['backend', true],
          ['livekit', false],
        ]),
      ),
    ).toEqual({
      tone: 'warn',
      text: 'Voice is not working right now',
    });
    expect(
      headline(
        snap([
          ['backend', true],
          ['database', false],
        ]),
      ).tone,
    ).toBe('down');
    expect(
      headline(
        snap([
          ['backend', true],
          ['valkey', false],
        ]),
      ).tone,
    ).toBe('warn');
  });
});

describe('aiPill', () => {
  it.each([
    [
      { where: 'network', state: 'up' },
      { label: 'Running', color: 'green' },
    ],
    [
      { where: 'network', state: 'down' },
      { label: 'Offline', color: 'amber' },
    ],
    [
      { where: 'server', state: 'down' },
      { label: 'Down', color: 'red' },
    ],
    [
      { where: 'server', state: 'downloading', percent: 43 },
      { label: 'Downloading 43%', color: 'blue' },
    ],
    [
      { where: 'cloud', state: 'unknown' },
      { label: 'Not checked', color: 'gray' },
    ],
  ] as const)('%o is %o', (view, pill) => expect(aiPill(view)).toEqual(pill));
});

describe('wherePill', () => {
  it.each([
    ['server', 'Local', 'green'],
    ['network', 'Remote · your network', 'violet'],
    ['offsite', 'Remote · off-site', 'amber'],
    ['cloud', 'Cloud', 'amber'],
  ] as const)('%s is %s', (where, label, color) =>
    expect(wherePill(where)).toEqual({ label, color }),
  );
});

describe('queuePills', () => {
  it('is one pill per thing going on, or Idle', () => {
    expect(queuePills({ queued: 0, running: 0, failed: 0, last: null })).toEqual([
      { label: 'Idle', color: 'gray' },
    ]);
    expect(queuePills({ queued: 2, running: 1, failed: 1, last: null })).toEqual([
      { label: '1 processing', color: 'blue' },
      { label: '2 waiting', color: 'amber' },
      { label: '1 failed', color: 'red' },
    ]);
  });
});

describe('loadColor', () => {
  it.each([
    [10, 'green'],
    [69, 'green'],
    [70, 'amber'],
    [90, 'red'],
  ] as const)('%i%% is %s', (percent, color) => expect(loadColor(percent)).toBe(color));
});

describe('ago', () => {
  it('uses the largest sensible unit', () => {
    expect(ago(0, 30_000)).toBe('just now');
    expect(ago(0, 90 * 60_000)).toBe('1 hour ago');
    expect(ago(0, 3 * 86_400_000)).toBe('3 days ago');
  });
});
