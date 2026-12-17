import { describe, expect, it } from 'vitest';

import type { StatusSnapshot } from '../../src/types/index.js';
import { ago, aiPill, headline, loadColor, modePills, queuePills } from '../../src/lib/summary.js';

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
      { modes: ['offload'], state: 'up' },
      { label: 'Running', color: 'green' },
    ],
    [
      { modes: ['offload'], state: 'down' },
      { label: 'Offline', color: 'amber' },
    ],
    [
      { modes: ['offload', 'local'], state: 'down' },
      { label: 'Offline', color: 'amber' },
    ],
    [
      { modes: ['local'], state: 'down' },
      { label: 'Down', color: 'red' },
    ],
    [
      { modes: ['local'], state: 'downloading', percent: 43 },
      { label: 'Downloading 43%', color: 'blue' },
    ],
    [
      { modes: ['cloud'], state: 'unknown' },
      { label: 'Not checked', color: 'gray' },
    ],
  ] as const)('%o is %o', (view, pill) =>
    expect(aiPill({ ...view, modes: [...view.modes] })).toEqual(pill),
  );
});

describe('modePills', () => {
  it('is Disabled, with an explanation, when there is no AI', () => {
    const [pill] = modePills(null);
    expect(pill).toMatchObject({ label: 'Disabled', color: 'gray' });
    expect(pill?.tip).toMatch(/switched off/);
  });

  it('is one pill per place the work can happen, each saying in a line what that means', () => {
    const pills = modePills({ modes: ['offload', 'local'], state: 'up' });
    expect(pills.map((p) => p.label)).toEqual(['Offloaded', 'Local']);
    expect(pills[0]?.tip).toMatch(/another computer on the same network/);
    expect(pills[1]?.tip).toMatch(/this server/);
  });

  it('says which cloud', () => {
    const tip = (cloud: 'anthropic' | 'openai' | 'other') =>
      modePills({ modes: ['cloud'], cloud, state: 'unknown' })[0]?.tip;
    expect(tip('anthropic')).toMatch(/Anthropic/);
    expect(tip('openai')).toMatch(/OpenAI/);
    expect(tip('other')).toMatch(/outside/);
  });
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
