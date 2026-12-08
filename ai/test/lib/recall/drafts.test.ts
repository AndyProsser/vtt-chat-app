import { describe, expect, it } from 'vitest';

import { handoutDrafts, splitPdfPages } from '../../../src/lib/recall/drafts.js';

describe('splitPdfPages', () => {
  it('splits on pdftotext form feeds and drops the empty tail, keeping blank pages so numbers stay true', () => {
    expect(splitPdfPages('one\f\ftwo\f')).toEqual(['one', '', 'two']);
    expect(splitPdfPages('only')).toEqual(['only']);
    expect(splitPdfPages('')).toEqual(['']);
  });
});

describe('handoutDrafts', () => {
  const h = { id: 'h1', title: 'Map', body: null, tags: ['skelling'], toParty: false };
  it('keeps the title and tags apart from the PDF pages, and gives each page its label', () => {
    const d = handoutDrafts(h, [{ mediaId: 'm1', pages: ['alpha', 'beta'] }]);
    expect(d.map((x) => [x.label, x.page ?? null, x.mediaId ?? null])).toEqual([
      ['Map', null, null],
      ['Map · page 1', 1, 'm1'],
      ['Map · page 2', 2, 'm1'],
    ]);
    expect(d.every((x) => x.ref === 'h1' && x.visibility === 'dm')).toBe(true);
  });
});
