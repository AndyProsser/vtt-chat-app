import { describe, expect, it, vi } from 'vitest';

import { createScenePreview, nextGapMs, type PreviewDeps } from '../../src/lib/scenePreview.js';

const loop = {
  soundId: 'rain',
  mode: 'loop' as const,
  volume: 0.6,
  minIntervalSec: null,
  maxIntervalSec: null,
};
const drip = {
  soundId: 'drip',
  mode: 'random' as const,
  volume: 0.5,
  minIntervalSec: 10,
  maxIntervalSec: 20,
};

function fake() {
  const timers: { fn: () => void; ms: number; id: number; live: boolean }[] = [];
  const played: [string, string, boolean, number][] = [];
  const deps: PreviewDeps = {
    play: vi.fn(async (...a: [string, string, boolean, number]) => void played.push(a)),
    stopAll: vi.fn(async () => undefined),
    setTimer: (fn, ms) => {
      const t = { fn, ms, id: timers.length, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => void ((h as { live: boolean }).live = false),
    random: () => 0.5,
  };
  const fire = () => timers.filter((t) => t.live).forEach((t) => ((t.live = false), t.fn()));
  return { deps, timers, played, fire };
}
const takes = (id: string) => [`${id}-take`];

describe('nextGapMs', () => {
  it('picks within the gap, and survives missing or backwards numbers', () => {
    expect(nextGapMs(10, 20, 0)).toBe(10_000);
    expect(nextGapMs(10, 20, 1)).toBe(20_000);
    expect(nextGapMs(10, 20, 0.5)).toBe(15_000);
    expect(nextGapMs(null, null, 0)).toBe(8_000);
    expect(nextGapMs(30, 5, 1)).toBe(30_000);
  });
});

describe('a scene preview', () => {
  it('starts every loop at once and schedules each random layer', () => {
    const f = fake();
    createScenePreview([loop, drip], takes, f.deps).start();
    expect(f.played).toEqual([['preview-1-0-loop', 'rain-take', true, 0.6]]);
    expect(f.timers.filter((t) => t.live).map((t) => t.ms)).toEqual([15_000]);
  });
  it('drops a random sound in each time its gap ends, and plans the next', () => {
    const f = fake();
    createScenePreview([drip], takes, f.deps).start();
    f.fire();
    f.fire();
    expect(f.played.map((p) => [p[0], p[2]])).toEqual([
      ['preview-1-0-0', false],
      ['preview-1-0-1', false],
    ]);
  });
  it('only ever uses preview ids', () => {
    const f = fake();
    createScenePreview([loop, drip], takes, f.deps).start();
    f.fire();
    expect(f.played.every((p) => p[0].startsWith('preview-'))).toBe(true);
  });
  it('stops everything and cancels what was waiting', () => {
    const f = fake();
    const preview = createScenePreview([loop, drip], takes, f.deps);
    preview.start();
    preview.stop();
    expect(preview.running).toBe(false);
    expect(f.deps.stopAll).toHaveBeenCalled();
    f.fire();
    expect(f.played).toHaveLength(1);
  });
  it('plays nothing for a sound with no takes', () => {
    const f = fake();
    createScenePreview([loop], () => [], f.deps).start();
    expect(f.played).toEqual([]);
  });
});
