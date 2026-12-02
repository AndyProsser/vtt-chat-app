import { describe, expect, it } from 'vitest';

import { sessionHeading } from '../../src/lib/history.js';

describe('sessionHeading', () => {
  it('leads with the storyteller’s title and keeps the date beside it', () => {
    expect(sessionHeading({ title: 'The Weeping Anchor' }, '2 Dec')).toEqual({
      heading: 'The Weeping Anchor',
      date: '2 Dec',
    });
  });
  it('falls back to the date alone before there is a title, or on an older server', () => {
    expect(sessionHeading({ title: null }, '2 Dec')).toEqual({ heading: '2 Dec', date: null });
    expect(sessionHeading({}, '2 Dec')).toEqual({ heading: '2 Dec', date: null });
  });
});
