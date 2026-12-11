// The "end of the movie" step (0.8.3): after a session teaches the memory, the entries it touched are compared with
// older ones that look related, and the model is asked one narrow question per pair: the same one under another name,
// connected (how), or neither. Other tools see one session at a time; this is where a campaign's memory connects what
// was said weeks apart.
//
// Cheap by design: candidates are picked by shared words, no model; one call per session, at most
// CONNECTION_PAIRS_MAX pairs. Careful by design: "same" is only ever a suggestion the DM accepts (a wrong merge would
// corrupt the memory, a missed one only waits), a link is kept only when it names nobody the two entries do not, and an
// entry only the DM may see never reaches the model.

import { keyOf } from './names.js';
import type { MemoryEntry, MemoryRelation } from './memory.js';
import { ungroundedInTale } from './quality/grounding.js';

/** The most pairs one session asks about: one model call of a few hundred tokens. */
export const CONNECTION_PAIRS_MAX = 24;
/** The most older entries one touched entry is paired with. */
const CANDIDATES_PER_ENTRY = 3;
/** How much two entries must share: a name word counts two, a gist word one. */
const MIN_SCORE = 2;
const MIN_WORD = 4;
const FACT_MAX_WORDS = 20;

const STOP = new Set(
  'with from that this they them their there have been were what when where which whom will would into onto over under about after before party session also only just some than then very more most other others another sells keeps'.split(
    ' ',
  ),
);

const wordsOf = (text: string): Set<string> =>
  new Set(
    keyOf(text)
      .split(' ')
      .filter((w) => w.length >= MIN_WORD && !STOP.has(w)),
  );

const visible = (e: MemoryEntry): boolean => e.visibility !== 'dm';

/** Pairs of (an entry this session touched, an older entry that may be the same or connected), best first. */
export function pickConnectionPairs(
  touched: readonly MemoryEntry[],
  all: readonly MemoryEntry[],
  /** `fromId|toId` of every link there already is. */
  related: ReadonlySet<string>,
  max = CONNECTION_PAIRS_MAX,
): [MemoryEntry, MemoryEntry][] {
  const profile = new Map<string, { names: Set<string>; gist: Set<string> }>();
  const of = (e: MemoryEntry) => {
    let p = profile.get(e.id);
    if (!p) {
      p = { names: wordsOf([e.name, ...e.aliases].join(' ')), gist: wordsOf(e.gist) };
      profile.set(e.id, p);
    }
    return p;
  };
  const score = (a: MemoryEntry, b: MemoryEntry): number => {
    const pa = of(a);
    const pb = of(b);
    const bAll = new Set([...pb.names, ...pb.gist]);
    let s = 0;
    for (const w of pa.names) if (bAll.has(w)) s += 2;
    for (const w of pa.gist) if (bAll.has(w)) s += pb.names.has(w) ? 2 : 1;
    return s;
  };
  const seen = new Set<string>();
  const out: [MemoryEntry, MemoryEntry][] = [];
  for (const t of touched.filter(visible)) {
    const ranked = all
      .filter((o) => visible(o) && o.id !== t.id)
      .filter((o) => !related.has(`${t.id}|${o.id}`) && !related.has(`${o.id}|${t.id}`))
      .map((o) => ({ o, s: score(t, o) }))
      .filter((x) => x.s >= MIN_SCORE)
      .sort((x, y) => y.s - x.s)
      .slice(0, CANDIDATES_PER_ENTRY);
    for (const { o } of ranked) {
      const key = [t.id, o.id].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([t, o]);
      if (out.length >= max) return out;
    }
  }
  return out;
}

const describe = (e: MemoryEntry): string =>
  `${e.name}${e.aliases.length ? ` (also: ${e.aliases.join(', ')})` : ''}, ${e.kind}: ${e.gist}`;

export function buildConnectionsPrompt(pairs: readonly [MemoryEntry, MemoryEntry][]): string {
  return [
    'You look for connections in the campaign memory of a tabletop role-playing group. Each numbered line below is a pair of entries from that memory, with what each one says. For each pair, decide one thing:',
    [
      '- same: they are one and the same (one person, place or thing called by two names, or a misheard name).',
      '- related: they are connected; say how in one short sentence, using only what the two entries say.',
      '- none: neither, or you cannot tell.',
      'Answer one line per pair, nothing else, in this form: number | same, or number | related | fact, or number | none.',
      'Never guess: when the entries do not show it, answer none.',
    ].join('\n'),
    pairs.map(([a, b], i) => `${i + 1}. ${describe(a)}\n   and ${describe(b)}`).join('\n'),
    'Answers:',
  ].join('\n\n');
}

export interface ConnectionsAnswer {
  same: [MemoryEntry, MemoryEntry][];
  related: MemoryRelation[];
}

/** The pairs the model called the same, and the links it gave; undefined when the answer is not in the form at all. */
export function parseConnectionsAnswer(
  text: string,
  pairs: readonly [MemoryEntry, MemoryEntry][],
): ConnectionsAnswer | undefined {
  const out: ConnectionsAnswer = { same: [], related: [] };
  let read = /^\s*none\.?\s*$/i.test(text);
  for (const raw of text.split('\n')) {
    const parts = raw
      .replace(/^[\s*-]+/, '')
      .split('|')
      .map((x) => x.trim());
    const n = Number(parts[0]?.replace(/\.$/, ''));
    const pair = Number.isInteger(n) ? pairs[n - 1] : undefined;
    const verdict = parts[1]?.toLowerCase();
    if (!pair || !verdict) continue;
    if (verdict === 'none') {
      read = true;
    } else if (verdict === 'same') {
      read = true;
      out.same.push(pair);
    } else if (verdict === 'related') {
      read = true;
      const fact = (parts[2] ?? '').replace(/\s+/g, ' ').trim();
      const [a, b] = pair;
      const source = `${describe(a)}\n${describe(b)}`;
      const names = [a.name, ...a.aliases, b.name, ...b.aliases];
      if (
        fact !== '' &&
        fact.split(' ').length <= FACT_MAX_WORDS &&
        ungroundedInTale(fact, source, names).length === 0
      )
        out.related.push({ from: a.name, to: b.name, fact });
    }
  }
  return read ? out : undefined;
}
