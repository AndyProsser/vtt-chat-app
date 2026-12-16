import { describe, expect, it } from 'vitest';

import { isUnreadHandout, unreadHandoutCount } from '../../src/lib/handoutReads.js';

describe('unread handouts', () => {
  it('is unread only when the server says it is not read', () => {
    expect(isUnreadHandout({ read: false })).toBe(true);
    expect(isUnreadHandout({ read: true })).toBe(false);
    // An older server sends no flag: nothing is unread, so no badge appears from nowhere.
    expect(isUnreadHandout({})).toBe(false);
  });

  it('never counts an archived handout: putting it away is the player’s own choice', () => {
    expect(isUnreadHandout({ read: false, archived: true })).toBe(false);
  });

  it('counts the unread ones in a list', () => {
    expect(
      unreadHandoutCount([{ read: false }, { read: true }, { read: false, archived: true }, {}]),
    ).toBe(1);
  });
});
