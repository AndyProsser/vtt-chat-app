import { describe, expect, it } from 'vitest';

import { archiveNote, buildPill } from '../../src/lib/loreBuilds.js';

const DAY = 86_400_000;
const b = (over: object) => ({
  id: 'b',
  status: 'done' as const,
  done: 0,
  total: 0,
  createdAt: 0,
  waiting: 0,
  sources: [],
  ...over,
});

describe('buildPill', () => {
  it('says how much is left to review, or that it is reviewed', () => {
    expect(buildPill(b({ waiting: 4 }))).toEqual({ label: '4 to review', color: 'violet' });
    expect(buildPill(b({}))).toEqual({ label: 'Reviewed', color: 'green' });
  });
  it('shows progress while reading, and a build that did not finish', () => {
    expect(buildPill(b({ status: 'running', done: 2, total: 5 })).label).toBe('Reading 2/5');
    expect(buildPill(b({ status: 'queued' })).label).toBe('Waiting');
    expect(buildPill(b({ status: 'failed' })).color).toBe('red');
  });
});

describe('archiveNote', () => {
  it('says how long an archived file has left', () => {
    expect(archiveNote(10 * DAY + 5, 0)).toBe('Deleted in 11 days');
    expect(archiveNote(DAY, 0)).toBe('Deleted tomorrow');
    expect(archiveNote(DAY / 2, 0)).toBe('Deleted today');
    expect(archiveNote(null, 0)).toBe('Kept until you delete it');
  });
});
