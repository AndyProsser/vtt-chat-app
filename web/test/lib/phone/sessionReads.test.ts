import { describe, expect, it } from 'vitest';

import { unreadCount } from '../../../src/lib/phone/sessionReads.js';

describe('unreadCount', () => {
  it('counts only sessions the server says are unread', () => {
    expect(unreadCount([{ read: false }, { read: true }, { read: false }])).toBe(2);
  });
  it('counts a session from an older server (no read flag) as read, so no count shows', () => {
    expect(unreadCount([{}, { read: true }])).toBe(0);
  });
  it('is zero for an empty list', () => {
    expect(unreadCount([])).toBe(0);
  });
});
