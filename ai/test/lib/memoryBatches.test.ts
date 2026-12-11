import { describe, expect, it } from 'vitest';

import { packMemoryBatches, splitMemoryBatch } from '../../src/lib/memory.js';

/** A budget in characters: a batch fits when its notes together are at most `max` characters. */
const under = (max: number) => (batch: readonly string[]) => batch.join('\n\n').length <= max;

describe('packMemoryBatches', () => {
  it('keeps everything in one batch when it fits', () => {
    expect(packMemoryBatches(['a', 'b', 'c'], under(100))).toEqual([['a', 'b', 'c']]);
  });

  it('packs chapters in order, as many to a batch as fit', () => {
    const notes = ['x'.repeat(40), 'y'.repeat(40), 'z'.repeat(40)];
    expect(packMemoryBatches(notes, under(90))).toEqual([[notes[0], notes[1]], [notes[2]]]);
  });

  it('cuts a chapter too big alone at its lines, carrying its section heading into the second half', () => {
    const chapter = [
      '## Non-player characters',
      '- Fennick Roe: a dockhand.',
      '- Hesper Doyle: a guildmaster.',
      '- Orla Brandt: a widow.',
    ].join('\n');
    const batches = packMemoryBatches([chapter], under(60));
    expect(batches.length).toBeGreaterThan(1);
    const all = batches.flat().join('\n');
    for (const name of ['Fennick Roe', 'Hesper Doyle', 'Orla Brandt']) expect(all).toContain(name);
    for (const b of batches) expect(b.join('\n')).toMatch(/^## Non-player characters/);
  });

  it('gives back a single line that cannot fit as it is, rather than losing it', () => {
    const line = 'w'.repeat(200);
    expect(packMemoryBatches([line], under(50))).toEqual([[line]]);
  });

  it('drops empty notes', () => {
    expect(packMemoryBatches(['', '  ', 'a'], under(100))).toEqual([['a']]);
  });
});

describe('splitMemoryBatch', () => {
  it('halves a batch of several chapters', () => {
    expect(splitMemoryBatch(['a', 'b', 'c', 'd'])).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('halves one chapter at its lines, keeping the heading on both halves', () => {
    const halves = splitMemoryBatch(['## Events\n- one\n- two\n- three\n- four']);
    expect(halves).toBeDefined();
    expect(halves![0].join('\n')).toBe('## Events\n- one\n- two');
    expect(halves![1].join('\n')).toBe('## Events\n- three\n- four');
  });

  it('cannot split a single line', () => {
    expect(splitMemoryBatch(['- one'])).toBeUndefined();
  });

  it('cannot split a heading and the one line under it (it would come back the same)', () => {
    expect(splitMemoryBatch(['## Events\n- one'])).toBeUndefined();
  });
});
