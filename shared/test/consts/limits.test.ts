import { describe, expect, it } from 'vitest';

import {
  MAX_BOARD_BUTTONS,
  MAX_HANDOUT_IMAGES,
  MAX_JOIN_MESSAGE,
  MAX_SCENE_LAYERS,
  MAX_SOUND_BYTES,
  MAX_TEXT_HANDOUT_CHARS,
} from '../../src/consts/limits.js';

describe('shared limits', () => {
  it('keep the values the server enforced before they moved here', () => {
    expect(MAX_SOUND_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_BOARD_BUTTONS).toBe(60);
    expect(MAX_SCENE_LAYERS).toBe(12);
    expect(MAX_TEXT_HANDOUT_CHARS).toBe(20_000);
    expect(MAX_HANDOUT_IMAGES).toBe(12);
    expect(MAX_JOIN_MESSAGE).toBe(280);
  });
});
