import { describe, expect, it } from 'vitest';

import { wholeFences } from '../../../src/lib/lore/fences.js';

describe('code fences in a cut-out handout', () => {
  it('gives back the opening fence a cut from inside a block lost', () => {
    expect(wholeFences('Map:\n```\n', '[ENTRANCE]\nlava\n```\nNote.')).toBe(
      '```\n[ENTRANCE]\nlava\n```\nNote.',
    );
  });

  it('closes a fence the cut leaves open', () => {
    expect(wholeFences('Map:\n', '```\n[ENTRANCE]\nlava')).toBe('```\n[ENTRANCE]\nlava\n```');
  });

  it('leaves a balanced cut alone', () => {
    expect(wholeFences('A\n```\nx\n```\n', 'plain text')).toBe('plain text');
    expect(wholeFences('', '```\nx\n```')).toBe('```\nx\n```');
  });
});
