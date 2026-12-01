import { describe, expect, it } from 'vitest';

import { ACTIVE_SCENE_TTL_MS, parseActiveScene } from '../../src/lib/activeScene.js';

describe('parseActiveScene', () => {
  const now = 1_000_000_000;
  it('believes a recent scene', () => {
    expect(parseActiveScene(JSON.stringify({ sceneId: 's1', at: now - 1000 }), now)).toBe('s1');
  });
  it('drops an old one, and damage', () => {
    expect(
      parseActiveScene(JSON.stringify({ sceneId: 's1', at: now - ACTIVE_SCENE_TTL_MS - 1 }), now),
    ).toBeUndefined();
    expect(parseActiveScene('x', now)).toBeUndefined();
    expect(parseActiveScene(null, now)).toBeUndefined();
    expect(parseActiveScene('{"sceneId":1,"at":1}', now)).toBeUndefined();
  });
});
