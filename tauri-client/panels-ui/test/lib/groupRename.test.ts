import { describe, expect, it } from 'vitest';

import { GROUP_NAME_MAX, groupPillColor, nextGroupName } from '../../src/lib/groupRename.js';

describe('nextGroupName', () => {
  it('trims what was typed', () => {
    expect(nextGroupName('Cellar', '  Attic ')).toBe('Attic');
  });
  it('saves nothing for an empty or unchanged name', () => {
    expect(nextGroupName('Cellar', '   ')).toBeUndefined();
    expect(nextGroupName('Cellar', 'Cellar')).toBeUndefined();
    expect(nextGroupName('Cellar', ' Cellar ')).toBeUndefined();
  });
  it('cuts a long name to the limit', () => {
    expect(nextGroupName('Cellar', 'x'.repeat(100))).toHaveLength(GROUP_NAME_MAX);
  });
});

describe('groupPillColor', () => {
  it('gives each of the eight slots a different colour and wraps around', () => {
    const colours = [0, 1, 2, 3, 4, 5, 6, 7].map(groupPillColor);
    expect(new Set(colours).size).toBe(8);
    expect(groupPillColor(8)).toBe(groupPillColor(0));
    expect(groupPillColor(-1)).toBe(groupPillColor(7));
  });
});
