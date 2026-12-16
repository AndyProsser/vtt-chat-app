import { LORE_SECTIONS } from '@vtt-chat-app/shared';
import { describe, expect, it } from 'vitest';

import { buildPiecePrompt, parsePieceAnswer, splitSource } from '../../../src/lib/lore/prompt.js';

describe('the piece prompt', () => {
  it('names all five sections and forbids invention', () => {
    const prompt = buildPiecePrompt('scribbles', 'Greywick is cursed.');
    for (const s of LORE_SECTIONS) expect(prompt).toContain(s);
    expect(prompt).toContain('Never invent');
    expect(prompt).toContain('Greywick is cursed.');
  });
});

describe('reading the answer', () => {
  it('reads notes and entries', () => {
    expect(
      parsePieceAnswer(
        [
          'NOTE | Premise | A curse lies on the coast. | a curse on the coast',
          'ENTRY | place | The Net Loft | the Loft | smells of tar | Greywick | the Net Loft stinks',
          'ENTRY | person | Ma Tide | - | runs the harbour | - | Ma Tide runs it',
        ].join('\n'),
      ),
    ).toEqual({
      notes: [
        { section: 'Premise', text: 'A curse lies on the coast.', excerpt: 'a curse on the coast' },
      ],
      entries: [
        {
          entryKind: 'place',
          name: 'The Net Loft',
          aliases: ['the Loft'],
          gist: 'smells of tar',
          parent: 'Greywick',
          excerpt: 'the Net Loft stinks',
        },
        {
          entryKind: 'person',
          name: 'Ma Tide',
          aliases: [],
          gist: 'runs the harbour',
          parent: null,
          excerpt: 'Ma Tide runs it',
        },
      ],
    });
  });
  it('takes nothing for a section that is not one of the five', () => {
    expect(parsePieceAnswer('NOTE | Recipes | stew | stew').notes).toEqual([]);
  });
  it.each(['NONE', '', 'I could not find anything useful.', 'ENTRY | broken'])(
    'gives nothing for %j',
    (answer) => expect(parsePieceAnswer(answer)).toEqual({ notes: [], entries: [] }),
  );
  it('calls an unknown kind "other"', () => {
    expect(
      parsePieceAnswer('ENTRY | vehicle | The Gull | - | a boat | - | x').entries[0]?.entryKind,
    ).toBe('other');
  });
});

describe('splitting a source', () => {
  it('takes template lines out, with their section and kind, and leaves the prose', () => {
    const r = splitSource(
      '## Places\n- Greywick: a fishing town.\nIt always rains.\n## People\n- Ma Tide: runs the harbour.',
    );
    expect(r.template).toEqual([
      {
        line: '- Greywick: a fishing town.',
        section: 'Places',
        entryKind: 'place',
        name: 'Greywick',
        aliases: [],
        parent: null,
        gist: 'a fishing town.',
      },
      {
        line: '- Ma Tide: runs the harbour.',
        section: 'People',
        entryKind: 'person',
        name: 'Ma Tide',
        aliases: [],
        parent: null,
        gist: 'runs the harbour.',
      },
    ]);
    expect(r.rest).toBe('It always rains.');
  });
  it('leaves a list that is not under Places or People to the AI', () => {
    const r = splitSource('- Remember: buy dice.');
    expect(r.template).toEqual([]);
    expect(r.rest).toBe('- Remember: buy dice.');
  });
  it('has no prose left when the source is only template lines', () => {
    expect(splitSource('## Places\n\n- Greywick: a town.\n').rest).toBe('');
  });
});

describe('an ENTRY line as a small model writes it', () => {
  it('is read without the place it is inside (qwen3.5:4b leaves that field out)', () => {
    expect(
      parsePieceAnswer(
        'ENTRY | person | Ma Tide | - | runs the harbour. | Ma Tide runs the harbour.',
      ).entries,
    ).toEqual([
      {
        entryKind: 'person',
        name: 'Ma Tide',
        aliases: [],
        gist: 'runs the harbour.',
        parent: null,
        excerpt: 'Ma Tide runs the harbour.',
      },
    ]);
  });

  it('is read with no sentence about it either', () => {
    expect(
      parsePieceAnswer('ENTRY | person | Perrin | - | "Perrin rows out at night."').entries,
    ).toEqual([
      {
        entryKind: 'person',
        name: 'Perrin',
        aliases: [],
        gist: '',
        parent: null,
        excerpt: '"Perrin rows out at night."',
      },
    ]);
  });
});
