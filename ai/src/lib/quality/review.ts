/**
 * The tale review (0.8.3): a second model reads the finished tale beside its notes and lists what the notes do not support.
 * Those sentences are cut, or, when a quarter of the tale is unsupported, the tale is written once more. A review that fails
 * or answers badly changes nothing: it can only ever make a tale better.
 */

import { buildReviewPrompt } from '../prompts.js';
import type { Ladder } from './ladder.js';

/** The share of sentences the review may cut before the tale is written again instead. */
const REWRITE_SHARE = 0.25;

const SENTENCES = /[^.!?\n]+[.!?]+["”']?\s*|[^.!?\n]+$|\n+/g;
const plain = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** What the reviewer listed, one claim per line, bullets and quotes removed; empty for NONE. */
function claimsOf(answer: string): string[] {
  const lines = answer
    .split('\n')
    .map((l) =>
      l
        .trim()
        .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
        .replace(/^["“'`]+|["”'`]+$/g, '')
        .trim(),
    )
    .filter((l) => l !== '');
  // NONE, alone or with a word of explanation after it ("NONE. Every fact is in the notes.").
  return lines.length > 0 && /^none\b/i.test(lines[0]!) ? [] : lines;
}

/** A sentence of the tale this many words long or more is found inside a longer line (the sentence and its reason). */
const MIN_WORDS_INSIDE = 3;

export async function reviewTale(
  ladder: Ladder,
  tale: string,
  notes: readonly string[],
  rewrite?: (unsupported: string[]) => Promise<string>,
): Promise<{ text: string; removed: string[] }> {
  const unchanged = { text: tale, removed: [] as string[] };
  const parts = tale.match(SENTENCES) ?? [tale];
  const sentences = parts.filter((p) => plain(p) !== '');
  // The sentence a listed line names: the line is part of it, or (when a reviewer adds its reason or quotes) it holds it.
  const heldBy = (claim: string): string | undefined => {
    const c = plain(claim);
    if (c === '') return undefined;
    return sentences.find((s) => {
      const p = plain(s);
      return p.includes(c) || (p.split(' ').length >= MIN_WORDS_INSIDE && c.includes(p));
    });
  };

  let claims: string[];
  try {
    // Lines that name no sentence of the tale (a lead-in, a paraphrase) are skipped, not a reason to refuse the answer
    // (0.8.3: all-or-nothing refused every review on the 10x VM run). Refused only when nothing in it can be used.
    const answer = await ladder.ask(buildReviewPrompt(tale, notes), (a) => {
      const listed = claimsOf(a);
      return listed.length === 0 || listed.some((c) => heldBy(c) !== undefined)
        ? undefined
        : 'unreadable';
    });
    claims = claimsOf(answer).filter((c) => heldBy(c) !== undefined);
  } catch {
    return unchanged;
  }
  if (claims.length === 0) return unchanged;

  const cut = new Set(claims.map((c) => heldBy(c)!));
  const removed = [...cut].map((s) => s.trim());
  if (cut.size === 0) return unchanged;
  if (rewrite && cut.size / sentences.length > REWRITE_SHARE) {
    try {
      const fresh = (await rewrite(removed)).trim();
      if (fresh !== '') return { text: fresh, removed };
    } catch {
      // Fall through to cutting: the tale is never left worse.
    }
  }
  const kept = parts
    .filter((p) => !cut.has(p))
    .join('')
    .trim();
  // A tale cut to nothing is not a tale: keep it whole.
  return kept === '' ? unchanged : { text: kept, removed };
}
