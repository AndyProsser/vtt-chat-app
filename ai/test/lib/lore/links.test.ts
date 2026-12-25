import { describe, expect, it } from 'vitest';

import {
  askedKey,
  buildLinkPrompt,
  judgeLinks,
  namedIn,
  pairKey,
  type LinkEntry,
} from '../../../src/lib/lore/links.js';

const entry = (id: string, name: string, aliases: string[] = []): LinkEntry => ({
  id,
  name,
  aliases,
});
const maerin = entry('a', 'Elder Maerin', ['the Elder']);
const joran = entry('b', 'Joran Vex');
const mine = entry('c', 'Emberdeep Mine');
const named = [maerin, joran, mine];

const piece = [
  '# Emberdeep',
  '',
  '## Elder Maerin',
  '',
  'She hired **Joran Vex** to seal the lower shaft.',
  '',
  '## The mine',
  '',
  'The Emberdeep Mine has been shut since spring.',
].join('\n');
const good = 'LINK | Elder Maerin | Joran Vex | Maerin hired Joran | She hired Joran Vex to seal';
const judge = (answer: string, taken = new Set<string>()) =>
  judgeLinks(answer, piece, named, taken);

describe('judgeLinks', () => {
  it('keeps a line whose words and names are there, the heading naming one of them', () => {
    expect(judge(good)).toEqual([{ fromId: 'a', toId: 'b', fact: 'Maerin hired Joran' }]);
  });

  it('reads a bulleted line with quoted words and an alias', () => {
    const line = '- LINK | the Elder | Joran Vex | Maerin hired Joran | "She hired  Joran Vex"';
    expect(judge(line)).toHaveLength(1);
  });

  it('drops words that are not in the material', () => {
    expect(judge('LINK | Elder Maerin | Joran Vex | x | Maerin betrayed Joran Vex')).toEqual([]);
  });

  it('drops a name that was not asked about, and an entry linked to itself', () => {
    expect(judge('LINK | Elder Maerin | Hollis | x | She hired Joran Vex')).toEqual([]);
    expect(judge('LINK | Elder Maerin | the Elder | x | She hired Joran Vex')).toEqual([]);
  });

  it('drops a name absent from the paragraph and the headings above it', () => {
    expect(
      judge('LINK | Joran Vex | Emberdeep Mine | x | She hired Joran Vex to seal the lower shaft'),
    ).toEqual([]);
  });

  it('drops a pair already taken, either way round, and a second line for a pair', () => {
    expect(judge(good, new Set([pairKey('b', 'a')]))).toEqual([]);
    const back = 'LINK | Joran Vex | Elder Maerin | again | She hired Joran Vex';
    expect(judge(`${good}\n${back}`)).toHaveLength(1);
  });

  it('keeps at most 8 from one piece and cuts a long fact', () => {
    const many = Array.from({ length: 11 }, (_, i) => entry(`n${i}`, `Person${i}x`));
    const text = many.map((e) => e.name).join(' met ');
    const answer = many
      .slice(1)
      .map((e) => `LINK | Person0x | ${e.name} | ${'f'.repeat(500)} | ${text}`)
      .join('\n');
    const out = judgeLinks(answer, text, many, new Set());
    expect(out).toHaveLength(8);
    expect(out[0]!.fact).toHaveLength(400);
  });

  it('reads a longer name left off the list as that name, not the shorter one inside it', () => {
    const long = entry('d', 'Elder Maerin Deadsnow');
    const text = 'Joran Vex robbed Elder Maerin Deadsnow.';
    const line = 'LINK | Elder Maerin | Joran Vex | x | Joran Vex robbed Elder Maerin';
    expect(judgeLinks(line, text, [maerin, joran], new Set(), [maerin, joran, long])).toEqual([]);
  });

  it('matches curly quotes against straight ones', () => {
    const text = 'Joran Vex is Elder Maerin’s “nephew”.';
    const line = 'LINK | Elder Maerin | Joran Vex | x | Joran Vex is Elder Maerin\'s "nephew';
    expect(judgeLinks(line, text, named, new Set())).toHaveLength(1);
  });

  it('saves nothing from prose or NONE', () => {
    expect(judge('NONE')).toEqual([]);
    expect(judge('Elder Maerin and Joran Vex are connected.')).toEqual([]);
  });
});

describe('namedIn', () => {
  it('does not count a name that only sits inside a longer one', () => {
    const long = entry('d', 'Elder Maerin Deadsnow');
    expect(namedIn('Elder Maerin Deadsnow waits.', [maerin, long])).toEqual([long]);
    expect(namedIn('Elder Maerin Deadsnow and Elder Maerin.', [maerin, long])).toHaveLength(2);
  });
});

describe('askedKey and buildLinkPrompt', () => {
  it('is the same for the same words and names, in any order', () => {
    expect(askedKey('p', [maerin, joran])).toBe(askedKey('p', [joran, maerin]));
    expect(askedKey('p', [maerin, joran])).not.toBe(askedKey('p', [maerin, mine]));
  });

  it('lists the names and the material', () => {
    const prompt = buildLinkPrompt(piece, named);
    expect(prompt).toContain('- Elder Maerin (also: the Elder)');
    expect(prompt).toContain('She hired **Joran Vex**');
  });
});
