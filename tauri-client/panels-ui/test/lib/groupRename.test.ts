import { describe, expect, it } from 'vitest';

import { GROUP_NAME_MAX, nextGroupName } from '../../src/lib/groupRename.js';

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
