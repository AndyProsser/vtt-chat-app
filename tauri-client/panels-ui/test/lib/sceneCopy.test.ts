import { describe, expect, it } from 'vitest';

import { copyBody, layerLine } from '../../src/lib/sceneDraft.js';

describe('copying a scene', () => {
  const scene = {
    id: 's1',
    name: 'Tavern',
    shared: true,
    layers: [
      {
        id: 'l1',
        soundId: 'a',
        mode: 'loop' as const,
        volume: 0.6,
        minIntervalSec: null,
        maxIntervalSec: null,
      },
      {
        id: 'l2',
        soundId: 'b',
        mode: 'random' as const,
        volume: 0.5,
        minIntervalSec: 8,
        maxIntervalSec: 20,
      },
    ],
  };
  it('names it a copy and drops the layer ids', () => {
    const body = copyBody(scene);
    expect(body.name).toBe('Tavern (copy)');
    expect(body.layers.map((l) => 'id' in l)).toEqual([false, false]);
    expect(body.layers[1]).toMatchObject({ soundId: 'b', minIntervalSec: 8, maxIntervalSec: 20 });
  });
  it('describes a layer in one line', () => {
    const name = (id: string) => (id === 'a' ? 'Chatter' : 'Mug');
    expect(layerLine(scene.layers[0]!, name)).toBe('Chatter, loop, 60%');
    expect(layerLine(scene.layers[1]!, name)).toBe('Mug, every 8 to 20 s, 50%');
  });
});
