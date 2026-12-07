import { afterEach, describe, expect, it } from 'vitest';

import {
  findHeading,
  notesRequestWaiting,
  requestNotesHeading,
  takeNotesHeading,
} from '../../src/lib/notesRequest.js';

afterEach(() => localStorage.clear());

describe('DM Notes heading requests', () => {
  it('hands the heading to the Notes page once, and is visible to the Campaign window until then', () => {
    requestNotesHeading('Secrets');
    expect(notesRequestWaiting()).toBe(true);
    expect(takeNotesHeading()).toBe('Secrets');
    expect(notesRequestWaiting()).toBe(false);
    expect(takeNotesHeading()).toBeUndefined();
  });
  it('keeps an empty heading: open Notes at the top', () => {
    requestNotesHeading('');
    expect(takeNotesHeading()).toBe('');
  });
  it('ignores a request that went stale', () => {
    requestNotesHeading('Secrets');
    expect(takeNotesHeading(Date.now() + 60_000)).toBeUndefined();
  });
  it('finds a heading ignoring case and spacing, and none for an empty or unknown one', () => {
    const hs = [{ text: 'Places' }, { text: 'The  story so far' }];
    expect(findHeading(hs, ' the story SO far ')).toBe(hs[1]);
    expect(findHeading(hs, 'Nowhere')).toBeUndefined();
    expect(findHeading(hs, '')).toBeUndefined();
  });
});
