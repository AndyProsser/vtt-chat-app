/**
 * The link question (0.9.6) and the rules for its answer. Decided by rule, never by the model's own confidence: a link
 * is kept only if the words it quotes are in the material and both entries are named where those words are.
 */
import { createHash } from 'node:crypto';

import { keyOf, namesOf, searchableNames } from '../names.js';

export interface LinkEntry {
  id: string;
  name: string;
  aliases: readonly string[];
}

export interface FoundLink {
  fromId: string;
  toId: string;
  fact: string;
}

/** The most names one question lists. */
export const MAX_NAMES = 30;
export const MAX_LINKS_PER_PIECE = 8;
const FACT_MAX_CHARS = 400;
/** Fewer quoted characters than this point at nothing. */
const MIN_QUOTE_CHARS = 8;

/** A pair of entries as one key, whichever way round. */
export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The entries the text names. Longer names are read first and blanked, so a name inside another is not a mention. */
export function namedIn(text: string, entries: readonly LinkEntry[]): LinkEntry[] {
  const spellings = entries
    .flatMap((entry) => searchableNames(entry).map((name) => ({ entry, name })))
    .sort((a, b) => b.name.length - a.name.length);
  const found = new Set<LinkEntry>();
  let left = text;
  for (const { entry, name } of spellings)
    left = left.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'giu'),
      (match) => {
        found.add(entry);
        return ' '.repeat(match.length);
      },
    );
  return entries.filter((e) => found.has(e));
}

export function askedKey(piece: string, named: readonly LinkEntry[]): string {
  return createHash('sha256')
    .update(JSON.stringify([piece, named.map((e) => e.id).sort()]))
    .digest('hex');
}

export function buildLinkPrompt(piece: string, named: readonly LinkEntry[]): string {
  const list = named
    .map((e) => `- ${e.name}${e.aliases.length > 0 ? ` (also: ${e.aliases.join(', ')})` : ''}`)
    .join('\n');
  return `You are reading a Dungeon Master's own notes for their tabletop campaign.
These names appear in the material:
${list}

Which of them does the material connect to each other? Write down only what it says. Never invent a connection.
Answer with one line per connection, fields separated by " | ", and nothing else:
LINK | first name | second name | one short sentence saying how they are connected | the words in the material that say so

Use only names from the list, spelled as listed. Copy the words from the material exactly.
If the material connects none of them, answer NONE.

Material:
"""
${piece}
"""`;
}

/** Text as it is compared: without Markdown marks, one space between words, any case. */
const squash = (s: string): string =>
  s
    .replace(/[*_`]/g, '')
    // A word processor's quotes and a model's plain ones are the same quote.
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Each paragraph with the headings it sits under: the places where two names count as being together. */
function contexts(piece: string): { paragraph: string; context: string }[] {
  const out: { paragraph: string; context: string }[] = [];
  const headings: { level: number; line: string }[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length === 0) return;
    const text = paragraph.join('\n');
    out.push({
      paragraph: squash(text),
      context: [...headings.map((h) => h.line), text].join('\n'),
    });
    paragraph = [];
  };
  for (const line of piece.split('\n')) {
    const level = /^\s{0,3}(#{1,6})\s/.exec(line)?.[1]?.length;
    if (level !== undefined) {
      flush();
      while (headings.length > 0 && headings[headings.length - 1]!.level >= level) headings.pop();
      headings.push({ level, line });
    } else if (line.trim() === '') flush();
    else paragraph.push(line);
  }
  flush();
  return out;
}

/** The lines of an answer that pass every rule. `taken` holds the pairs already linked, or deleted by the DM. */
export function judgeLinks(
  answer: string,
  piece: string,
  named: readonly LinkEntry[],
  taken: ReadonlySet<string>,
  /** Every entry there is: a longer name that was not listed must still not read as a shorter one inside it. */
  everyone: readonly LinkEntry[] = named,
): FoundLink[] {
  const byName = new Map<string, LinkEntry>();
  for (const e of named) for (const k of namesOf(e)) byName.set(k, e);
  const paragraphs = contexts(piece);
  const used = new Set(taken);
  const out: FoundLink[] = [];
  for (const raw of answer.split('\n')) {
    if (out.length >= MAX_LINKS_PER_PIECE) break;
    const [tag, first, second, fact, ...rest] = raw
      .trim()
      .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
      .split('|')
      .map((f) => f.trim());
    if (tag !== 'LINK' || !first || !second || !fact) continue;
    const from = byName.get(keyOf(first));
    const to = byName.get(keyOf(second));
    if (!from || !to || from.id === to.id || used.has(pairKey(from.id, to.id))) continue;
    const quote = squash(rest.join(' | ').replace(/^["'“‘]+|["'”’.…]+$/g, ''));
    if (quote.length < MIN_QUOTE_CHARS) continue;
    const together = paragraphs.some(
      (p) =>
        p.paragraph.includes(quote) &&
        namedIn(p.context, everyone).filter((e) => e.id === from.id || e.id === to.id).length === 2,
    );
    if (!together) continue;
    used.add(pairKey(from.id, to.id));
    out.push({ fromId: from.id, toId: to.id, fact: fact.slice(0, FACT_MAX_CHARS) });
  }
  return out;
}
