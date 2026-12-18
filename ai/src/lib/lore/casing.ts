/**
 * A name in the case the DM's own material writes it. The model often hands back "hel's coin" for what the source
 * calls *Hel's Coin*, and a shelf or glossary full of lowercase items beside capitalised ones reads as careless.
 * Where the source has the name, its spelling wins; where it spells the name several ways, the one with the most
 * capitals does (the lowercase one is usually the same item named in passing). It never takes a capital away. A capital only because a line or a
 * sentence starts there says nothing about the name, so such an occurrence is ignored.
 */
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const capitals = (s: string): number => (s.match(/\p{Lu}/gu) ?? []).length;

/** True when `index` is the first word of a line or sentence, past any markdown that dresses it. */
function startsSentence(text: string, index: number): boolean {
  const before = text.slice(0, index).replace(/[\s*_>#-]+$/, '');
  return before === '' || /[.!?:]$/.test(before) || text.slice(before.length, index).includes('\n');
}

export function inSourceCase(name: string, text: string): string {
  const words = name.trim().split(/\s+/).map(escape);
  if (words.length === 0 || words[0] === '') return name;
  const pattern = new RegExp(words.join('\\s+'), 'giu');
  let best: string | null = null;
  for (const match of text.matchAll(pattern)) {
    if (startsSentence(text, match.index)) continue;
    const spelling = match[0].replace(/\s+/g, ' ');
    if (best === null || capitals(spelling) > capitals(best)) best = spelling;
  }
  // Only ever adds capitals: "the Salt Choir" mid-sentence does not make "The Salt Choir" a worse name.
  return best !== null && capitals(best) > capitals(name) ? best : name;
}

const SMALL = new Set([
  'a',
  'an',
  'the',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'by',
  'and',
  'or',
  'but',
  'nor',
]);

/**
 * A name as a heading: each word starts with a capital, except the small joining words in the middle ("Gem of
 * Brightness"). Capitals the name already has are kept, so "Hel's Coin" and "DM" are not touched. A long word in
 * capitals ("CINDER GALLERY", from a shouted heading in the source) is a heading's style and not the name's, so it
 * becomes "Cinder Gallery"; a short one ("DM", "SRD") is left, as it is probably an abbreviation.
 */
const letters = (w: string): number => (w.match(/\p{L}/gu) ?? []).length;

export function titled(name: string): string {
  // A name with no lowercase at all is a shouted heading, so its three-letter words ("THE") are shouted too.
  const allCaps = !/\p{Ll}/u.test(name);
  const shouted = (w: string): boolean => !/\p{Ll}/u.test(w) && letters(w) >= (allCaps ? 3 : 4);
  return name
    .trim()
    .split(/(\s+)/)
    .map((word, i) => {
      const w = shouted(word) ? word.toLowerCase() : word;
      return i === 0 || !SMALL.has(w)
        ? w.replace(/^(\P{L}*)(\p{Ll})/u, (_, lead: string, c: string) => lead + c.toUpperCase())
        : w;
    })
    .join('');
}
