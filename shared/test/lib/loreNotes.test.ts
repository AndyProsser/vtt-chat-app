import { describe, expect, it } from 'vitest';

import { readSection, writeSection } from '../../src/lib/loreNotes.js';

const page = '## House rules\nno elves\n\n## Places\nold text\n\n## My plans\nkeep me';

describe('notes sections', () => {
  it('reads one section', () => {
    expect(readSection(page, 'Places')).toBe('old text');
    expect(readSection(page, 'Premise')).toBeNull();
    expect(readSection('## Places\n\n## People\nx', 'Places')).toBe('');
  });
  it('replaces one section and touches nothing else', () => {
    expect(writeSection(page, 'Places', '- Greywick: a town.')).toBe(
      '## House rules\nno elves\n\n## Places\n- Greywick: a town.\n\n## My plans\nkeep me',
    );
  });
  it('adds a missing section below what is there', () => {
    expect(writeSection('## House rules\nno elves', 'Premise', 'A curse.')).toBe(
      '## House rules\nno elves\n\n## Premise\nA curse.',
    );
  });
  it('writes into an empty page', () => {
    expect(writeSection('', 'Premise', 'A curse.')).toBe('## Premise\nA curse.');
  });
  it('writes the last section of a page', () => {
    expect(writeSection('## Places\nold', 'Places', 'new')).toBe('## Places\nnew');
  });
  it('stops at a level 1 heading', () => {
    expect(readSection('## Places\nold\n# Appendix\nmine', 'Places')).toBe('old');
  });
  it('keeps the DM’s own sub-headings inside their section', () => {
    expect(readSection('## Places\nold\n### The docks\nwet', 'Places')).toBe(
      'old\n### The docks\nwet',
    );
  });
  it('demotes headings in the new text so they cannot open a section', () => {
    const out = writeSection(page, 'Places', '# Big\n## My plans\nsneaky');
    expect(readSection(out, 'Places')).toBe('### Big\n### My plans\nsneaky');
    expect(out.match(/^## My plans$/gm)).toHaveLength(1);
  });
  it('cannot swallow the headings below it with an unclosed code fence', () => {
    const out = writeSection(page, 'Places', 'a map\n```\nhalf a fence');
    expect(readSection(out, 'Places')).toBe('a map\n```\nhalf a fence\n```');
  });
  it('ignores a ## line inside a fenced code block', () => {
    expect(readSection('## Places\n```\n## not a heading\n```\nend', 'Places')).toBe(
      '```\n## not a heading\n```\nend',
    );
  });
});
