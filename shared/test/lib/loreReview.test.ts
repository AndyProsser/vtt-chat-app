import { describe, expect, it } from 'vitest';

import type { LoreReviewItem } from '../../src/types/lore.js';
import { LORE_STAGES, loreStageOf, loreStages } from '../../src/lib/loreReview.js';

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
