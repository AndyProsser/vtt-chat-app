import { describe, expect, it } from 'vitest';

import {
  activityText,
  bumpActivity,
  showsDot,
  shownCount,
  totalShown,
  type TableActivity,
} from '../../src/lib/tableActivity.js';

const a = (chat: number, whispers: number, recording = false): TableActivity => ({
  chat,
  whispers,
  recording,
});

describe('the level decides what is shown', () => {
  it('Default counts all chat and whispers, Own only whispers, None nothing', () => {
    expect(shownCount(a(5, 2), 'default')).toBe(7);
    expect(shownCount(a(5, 2), 'own')).toBe(2);
    expect(shownCount(a(5, 2), 'none')).toBe(0);
    expect(shownCount(undefined, 'default')).toBe(0);
  });
  it('shows the recording dot under Default and Own, never under None', () => {
    expect(showsDot(a(0, 0, true), 'default')).toBe(true);
    expect(showsDot(a(0, 0, true), 'own')).toBe(true);
    expect(showsDot(a(0, 0, true), 'none')).toBe(false);
    expect(showsDot(a(0, 0, false), 'default')).toBe(false);
  });
  it('writes a count as itself up to 99, then 99+, and nothing for zero', () => {
    expect(activityText(0)).toBeUndefined();
    expect(activityText(7)).toBe('7');
    expect(activityText(99)).toBe('99');
    expect(activityText(100)).toBe('99+');
  });
  it('totals the tables other than the one being read, at the level', () => {
    const all = { x: a(3, 1), y: a(0, 2), here: a(9, 9) };
    expect(totalShown(all, 'default', 'here')).toBe(6);
    expect(totalShown(all, 'own', 'here')).toBe(3);
    expect(totalShown(all, 'none', 'here')).toBe(0);
  });
});

describe('counting what arrives', () => {
  it('adds one chat line, one whisper, or lights the recording dot, and never mutates', () => {
    const start = a(1, 1);
    expect(bumpActivity(start, 'chat')).toEqual(a(2, 1));
    expect(bumpActivity(start, 'whisper')).toEqual(a(1, 2));
    expect(bumpActivity(start, 'recording')).toEqual(a(1, 1, true));
    expect(bumpActivity(undefined, 'chat')).toEqual(a(1, 0));
    expect(start).toEqual(a(1, 1));
  });
  it('ignores a kind it does not know (a newer server)', () => {
    expect(bumpActivity(a(1, 1), 'something-new' as never)).toEqual(a(1, 1));
  });
});
