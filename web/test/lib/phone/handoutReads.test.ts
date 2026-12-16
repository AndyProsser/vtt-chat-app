import { describe, expect, it } from 'vitest';

import { isUnreadHandout, unreadHandoutCount } from '../../../src/lib/phone/handoutReads.js';

describe('unread handouts (phone)', () => {
  it('is unread only when the server says it is not read, and never when archived', () => {
    expect(isUnreadHandout({ read: false })).toBe(true);
    expect(isUnreadHandout({ read: true })).toBe(false);
    expect(isUnreadHandout({})).toBe(false);
    expect(isUnreadHandout({ read: false, archived: true })).toBe(false);
  });

  it('counts the unread ones', () => {
    expect(
      unreadHandoutCount([{ read: false }, { read: true }, { read: false, archived: true }]),
    ).toBe(1);
  });
});
