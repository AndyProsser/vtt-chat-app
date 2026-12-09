import { describe, expect, it } from 'vitest';

import {
  chatDrafts,
  handoutDrafts,
  splitPdfPages,
  taleDrafts,
} from '../../../src/lib/recall/drafts.js';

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

describe('who may read a draft', () => {
  it('lets members read a tale and a handout shared with the party, and nothing else', () => {
    const tales = taleDrafts(3, [
      { kind: 'session', subject: '', text: '# The Bell\n\nThe party rang it.' },
      { kind: 'chapter', subject: '2', text: 'Chapter two text.' },
      { kind: 'character', subject: 'Mira', text: 'Mira kept the key.' },
    ]);
    expect(tales.map((d) => [d.source, d.audience, d.visibility])).toEqual([
      ['tale', 'members', 'table'],
      ['tale', 'members', 'table'],
      ['tale', 'members', 'table'],
    ]);
    const h = { id: 'h1', title: 'Map', body: 'x', tags: [] };
    expect(handoutDrafts({ ...h, toParty: true }).every((d) => d.audience === 'members')).toBe(
      true,
    );
    expect(handoutDrafts({ ...h, toParty: false }).every((d) => d.audience === 'dm')).toBe(true);
    const chat = chatDrafts([{ id: 'c1', at: 0, name: 'Mira', text: 'hello' }]);
    expect(chat.every((d) => d.audience === 'dm')).toBe(true);
  });

  it('labels and keys a tale so History can read its kind back', () => {
    const [session, chapter, character] = taleDrafts(3, [
      { kind: 'session', subject: '', text: 'The party rang the bell.' },
      { kind: 'chapter', subject: '2', text: 'Chapter two text.' },
      { kind: 'character', subject: 'Mira', text: 'Mira kept the key.' },
    ]);
    expect([session!.label, session!.ref]).toEqual(['Session 3 · Tale', 'session:']);
    expect([chapter!.label, chapter!.ref]).toEqual(['Session 3 · Chapter 2', 'chapter:2']);
    expect([character!.label, character!.ref]).toEqual(['Session 3 · Mira', 'character:Mira']);
  });
});
