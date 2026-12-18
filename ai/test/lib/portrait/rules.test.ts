import { describe, expect, it } from 'vitest';

import {
  freshSuggestions,
  leaks,
  pickSpotlight,
  bardLines,
  visibleLines,
  type PortraitLine,
} from '../../../src/lib/portrait/rules.js';

const line = (id: string, over: Partial<PortraitLine> = {}): PortraitLine => ({
  id,
  characterId: 'c1',
  text: `line ${id}`,
  source: 'sheet',
  edited: false,
  approved: false,
  removed: false,
  sightings: 0,
  ...over,
});
const ids = (lines: PortraitLine[]) => lines.map((l) => l.id);

describe('visibleLines', () => {
  it('keeps a play trait hidden until a second session shows it', () => {
    const once = line('a', { source: 'play', sightings: 1 });
    expect(visibleLines([once])).toEqual([]);
    expect(ids(visibleLines([{ ...once, sightings: 2 }]))).toEqual(['a']);
  });

  it('keeps an edited play line however often it was seen', () => {
    expect(ids(visibleLines([line('a', { source: 'play', edited: true })]))).toEqual(['a']);
  });

  it('never shows a removed line', () => {
    expect(visibleLines([line('a', { removed: true })])).toEqual([]);
  });

  it('puts what people wrote first and stops at eight', () => {
    const lines = [
      ...Array.from({ length: 8 }, (_, i) => line(`s${i}`, { approved: true })),
      line('play', { source: 'play', sightings: 2 }),
      line('edited', { edited: true }),
      line('hand', { source: 'hand' }),
    ];
    const shown = ids(visibleLines(lines));
    expect(shown).toHaveLength(8);
    expect(shown.slice(0, 3)).toEqual(['hand', 'edited', 's0']);
    expect(shown).not.toContain('play');
  });
});

describe('leaks', () => {
  const secret = [
    'She swore an oath to Vecna. Her brother Tomas burned the old mill at night and ran.',
  ];
  const open = ['Liath', 'Aasimar', 'Sorcerer', 'Hermit', 'silver hair'];

  it('rejects a name only the backstory knows', () => {
    expect(leaks('Flinches when Vecna is named', secret, open)).toBe(true);
    expect(leaks("Keeps Tomas's ring", secret, open)).toBe(true);
  });

  it('rejects a name that opens a sentence in the backstory', () => {
    expect(leaks('Speaks of Strahd in a whisper', ['Strahd took everything.'], open)).toBe(true);
  });

  it('rejects a secret name however it is written', () => {
    expect(leaks('flinches when vecna is named', secret, open)).toBe(true);
    expect(leaks('Flinches when VECNA is named', secret, open)).toBe(true);
    // a zero-width space inside the name, and full-width letters
    expect(leaks('Flinches when Vec\u200bna is named', secret, open)).toBe(true);
    expect(leaks('Flinches when \uff36ecna is named', secret, open)).toBe(true);
  });

  it('allows the character’s own name, race and class', () => {
    const own = ['Liath the Aasimar was a Sorcerer before she was anything else.'];
    expect(leaks('Liath walks like a Sorcerer and an Aasimar', own, open)).toBe(false);
  });

  it('rejects a copied run of four words', () => {
    expect(leaks('the kind who burned the old mill', secret, open)).toBe(true);
    expect(leaks('watches fires long after others look away', secret, open)).toBe(false);
  });

  it('allows a run the open fields also hold', () => {
    expect(
      leaks(
        'a fall of long silver hair',
        ['her long silver hair and eyes'],
        ['a fall of long silver hair'],
      ),
    ).toBe(false);
  });
});

describe('freshSuggestions', () => {
  it('does not suggest a removed line again, whatever its case and punctuation', () => {
    const lines = [line('a', { text: 'Watches fires, silently.', removed: true })];
    expect(freshSuggestions(['watches fires silently', 'Hums', 'hums!', ' '], lines)).toEqual([
      'Hums',
    ]);
  });

  it('drops a line too long to keep', () => {
    expect(freshSuggestions(['x'.repeat(201)], [])).toEqual([]);
  });
});

describe('pickSpotlight', () => {
  it('takes the two longest unfeatured', () => {
    const who = [
      { characterId: 'a', featuredAt: 30 },
      { characterId: 'b', featuredAt: null },
      { characterId: 'c', featuredAt: 10 },
    ];
    expect(pickSpotlight(who).map((w) => w.characterId)).toEqual(['b', 'c']);
    expect(pickSpotlight([])).toEqual([]);
  });
});

describe('ordinary words that open a sentence', () => {
  const secret = [
    'Nothing remained of the house. Growing up, she kept to herself. Quiet and watchful, she trusts no one.',
    'Freedom. Chains are meant to be broken.',
    'Her mother was an Elf.',
  ];

  it('are not names', () => {
    const open = ['Liath', 'Half-Elf'];
    for (const line of [
      'says nothing when strangers ask about her past',
      'growing restless in crowded rooms',
      'values her freedom above coin',
      'quiet and watchful in a crowd',
      'moves like an elf',
    ])
      expect(leaks(line, secret, open), line).toBe(false);
  });
});

describe('the past retold in other words', () => {
  const past = [
    'Pim owes forty gold crowns to a lending house after forging a marriage certificate for a friend. He sends money home to his aunt and tells her he is a successful wine merchant.',
  ];
  const told = (l: string) => leaks(l, past, [], past);

  it('is caught when two telling words of one sentence come back', () => {
    expect(told('Smiles when explaining how he forged a marriage certificate.')).toBe(true);
    expect(told('Sends gold home to an aunt who believes he is wealthy.')).toBe(true);
  });

  it('is not caught by one word, or by words from different sentences', () => {
    expect(told('Counts his gold twice.')).toBe(false);
    expect(told('Sniffs every wine as if he had a friend to impress.')).toBe(false);
    expect(told('Wears an immaculate waistcoat.')).toBe(false);
  });
});

describe('a line read from a sheet', () => {
  const pending = line('p', { source: 'sheet' });

  it('is shown, but not for the bard until a person accepts or rewrites it', () => {
    expect(ids(visibleLines([pending]))).toEqual(['p']);
    expect(bardLines([pending])).toEqual([]);
    expect(ids(bardLines([{ ...pending, approved: true }]))).toEqual(['p']);
    expect(ids(bardLines([{ ...pending, edited: true }]))).toEqual(['p']);
    expect(bardLines([{ ...pending, approved: true, removed: true }])).toEqual([]);
  });

  it('never crowds another line out while it waits', () => {
    const played = Array.from({ length: 8 }, (_, i) =>
      line(`h${i}`, { source: 'play', sightings: 2 }),
    );
    expect(bardLines([pending, ...played])).toHaveLength(8);
    expect(ids(visibleLines([pending, ...played]))).toHaveLength(9);
  });
});
