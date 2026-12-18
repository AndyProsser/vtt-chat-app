import { describe, expect, it } from 'vitest';

import { parseStory } from '../../src/lib/parseStory.js';

const empty = {
  backstory: '',
  allies: '',
  organisations: '',
  enemies: '',
  otherNotes: '',
  personality: '',
  ideals: '',
  bonds: '',
  flaws: '',
  appearance: '',
  background: '',
};

describe('parseStory', () => {
  it('maps D&D Beyond’s fields', () => {
    expect(
      parseStory({
        notes: {
          backstory: ' Born in ash. ',
          allies: 'a',
          organizations: 'o',
          enemies: 'e',
          otherNotes: 'n',
        },
        traits: {
          personalityTraits: 'p',
          ideals: 'i',
          bonds: 'b',
          flaws: 'f',
          appearance: 'scarred',
        },
        background: { definition: { name: 'Hermit' } },
      }),
    ).toEqual({
      backstory: 'Born in ash.',
      allies: 'a',
      organisations: 'o',
      enemies: 'e',
      otherNotes: 'n',
      personality: 'p',
      ideals: 'i',
      bonds: 'b',
      flaws: 'f',
      appearance: 'scarred',
      background: 'Hermit',
    });
  });

  it('takes a custom background’s name', () => {
    const story = parseStory({
      background: { definition: null, customBackground: { name: 'Tinker' } },
    });
    expect(story.background).toBe('Tinker');
  });

  it('leaves missing or non-text fields empty', () => {
    expect(parseStory(null)).toEqual(empty);
    expect(parseStory({ notes: { backstory: 7 }, traits: null, background: {} })).toEqual(empty);
  });

  it('caps each field at 6000 characters', () => {
    expect(parseStory({ notes: { backstory: 'x'.repeat(9000) } }).backstory).toHaveLength(6000);
  });
});
