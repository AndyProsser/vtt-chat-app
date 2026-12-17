import { describe, expect, it } from 'vitest';

import type { LoreReviewItem } from '../../src/types/lore.js';
import { readSection, writeSection } from '../../src/lib/loreNotes.js';
import { LORE_STAGES, loreStageOf, loreStages, noteView } from '../../src/lib/loreReview.js';
import type { LoreSection } from '../../src/consts/lore.js';

type Kind = LoreReviewItem['kind'];

function item(kind: Kind, id = kind): LoreReviewItem {
  const base = { id, sources: [{ id: 's1', title: 'Source' }], outOfDate: false };
  switch (kind) {
    case 'notes':
      return { ...base, kind, section: 'Places', before: '', after: 'x', excerpts: [] };
    case 'memory':
      return {
        ...base,
        kind,
        entryId: null,
        name: 'Mara',
        entryKind: 'person',
        aliases: [],
        gist: '',
        excerpt: '',
      };
    case 'contradiction':
      return { ...base, kind, section: 'Places', about: 'the inn', options: [] };
    case 'handout':
      return { ...base, kind, title: 'Letter', body: 'text', pictureSourceId: null };
    case 'loot':
      return { ...base, kind, name: 'Sword', description: '', quantity: 1 };
    case 'whisper':
      return { ...base, kind, recipientName: null, text: 'psst' };
  }
}

describe('Lore Import review stages', () => {
  it('lists the stages in the order they are reviewed', () => {
    expect(LORE_STAGES).toEqual(['notes', 'memory', 'handouts', 'loot']);
  });

  it('maps each kind to its stage', () => {
    expect(loreStageOf(item('notes'))).toBe('notes');
    expect(loreStageOf(item('memory'))).toBe('memory');
    expect(loreStageOf(item('handout'))).toBe('handouts');
    expect(loreStageOf(item('loot'))).toBe('loot');
    expect(loreStageOf(item('whisper'))).toBeNull();
  });

  it('counts a contradiction in the notes stage', () => {
    expect(loreStageOf(item('contradiction'))).toBe('notes');
  });

  it('leaves out empty stages and keeps the fixed order', () => {
    const stages = loreStages([
      item('loot', 'l1'),
      item('notes', 'n1'),
      item('loot', 'l2'),
      item('memory', 'm1'),
    ]);
    expect(stages.map((s) => s.stage)).toEqual(['notes', 'memory', 'loot']);
    expect(stages[2]?.items.map((i) => i.id)).toEqual(['l1', 'l2']);
  });

  it('drops whisper items', () => {
    expect(loreStages([item('whisper')])).toEqual([]);
  });
});

function notesItem(
  section: LoreSection,
  before: string,
  after: string,
  extra: Partial<Extract<LoreReviewItem, { kind: 'notes' }>> = {},
): LoreReviewItem {
  return {
    id: `n-${section}`,
    kind: 'notes',
    section,
    before,
    after,
    excerpts: [],
    sources: [{ id: 's1', title: 'Source' }],
    outOfDate: false,
    ...extra,
  };
}

const page = '## Places\nold\n\n## People\nMara runs the inn.\n\n## My plans\nkeep me';

describe('the whole note with Lore Import’s changes laid over it', () => {
  it('shows an added suggestion as one change after the unchanged section text', () => {
    const view = noteView(page, [notesItem('Places', 'old', 'old\n\nnew')]);
    expect(view).toEqual([
      { kind: 'same', text: '## Places\nold', lines: 2 },
      {
        kind: 'change',
        itemId: 'n-Places',
        section: 'Places',
        removed: '',
        added: 'new',
        newSection: false,
        outOfDate: false,
      },
      { kind: 'same', text: '## People\nMara runs the inn.\n\n## My plans\nkeep me', lines: 5 },
    ]);
  });

  it('shows the old text as removed when the new text does not start with it', () => {
    const view = noteView(page, [notesItem('Places', 'old', 'something else')]);
    expect(view[0]).toEqual({ kind: 'same', text: '## Places', lines: 1 });
    expect(view[1]).toMatchObject({ kind: 'change', removed: 'old', added: 'something else' });
  });

  it('puts a section the note does not have at the end, with its heading', () => {
    const view = noteView(page, [notesItem('Premise', '', 'A siege.')]);
    const last = view.at(-1);
    expect(last).toMatchObject({
      kind: 'change',
      section: 'Premise',
      removed: '',
      added: '## Premise\nA siege.',
      newSection: true,
    });
    expect(view.slice(0, -1).every((s) => s.kind === 'same')).toBe(true);
  });

  it('counts unchanged text in lines', () => {
    const view = noteView(page, [
      notesItem('People', 'Mara runs the inn.', 'Mara runs the inn.\n\nx'),
    ]);
    expect(view[0]).toMatchObject({ kind: 'same', lines: 5 });
  });

  it('puts changes to two sections in document order', () => {
    const view = noteView(page, [
      notesItem('People', 'Mara runs the inn.', 'Mara runs the inn.\n\nb'),
      notesItem('Places', 'old', 'old\n\na'),
    ]);
    const changes = view.flatMap((s) => (s.kind === 'change' ? [s.section] : []));
    expect(changes).toEqual(['Places', 'People']);
  });

  it('carries outOfDate through and ignores other kinds', () => {
    const view = noteView(page, [
      notesItem('Places', 'old', 'old\n\nnew', { outOfDate: true }),
      item('loot'),
      item('memory'),
    ]);
    expect(view.filter((s) => s.kind === 'change')).toEqual([
      expect.objectContaining({ outOfDate: true }),
    ]);
  });

  it('does not call it an addition when the new text only continues the last word', () => {
    const view = noteView('## People\nBob', [notesItem('People', 'Bob', 'Bobby is here')]);
    expect(view.find((s) => s.kind === 'change')).toMatchObject({
      removed: 'Bob',
      added: 'Bobby is here',
    });
  });

  it('shows two suggestions for one section as two changes after its text, none lost', () => {
    const view = noteView(page, [
      notesItem('Places', 'old', 'old\n\nfirst', { id: 'p1' }),
      notesItem('Places', 'old', 'old\n\nsecond', { id: 'p2' }),
    ]);
    expect(view.flatMap((s) => (s.kind === 'change' ? [s.added] : []))).toEqual([
      'first',
      'second',
    ]);
  });

  it('reads back as accepting every suggestion would write', () => {
    const items = [
      notesItem('Places', 'old', 'old\n\nnew'),
      notesItem('People', 'Mara runs the inn.', 'Someone else.'),
      notesItem('Premise', '', 'A siege.'),
    ];
    const shown = noteView(page, items)
      .map((s) => (s.kind === 'same' ? s.text : s.added))
      .join('\n\n');
    const written = items.reduce(
      (body, i) => (i.kind === 'notes' ? writeSection(body, i.section, i.after) : body),
      page,
    );
    for (const section of ['Places', 'People', 'Premise'] as const)
      expect(readSection(shown, section)).toBe(readSection(written, section));
  });
});
