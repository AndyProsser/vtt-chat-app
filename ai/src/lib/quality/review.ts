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
  return lines.length === 1 && /^none\.?$/i.test(lines[0]!) ? [] : lines;
}

export async function reviewTale(
  ladder: Ladder,
  tale: string,
  notes: readonly string[],
  rewrite?: (unsupported: string[]) => Promise<string>,
): Promise<{ text: string; removed: string[] }> {
  const unchanged = { text: tale, removed: [] as string[] };
  const parts = tale.match(SENTENCES) ?? [tale];
  const sentences = parts.filter((p) => plain(p) !== '');
  const heldBy = (claim: string): string | undefined =>
    sentences.find((s) => plain(s).includes(plain(claim)) && plain(claim) !== '');

  let claims: string[];
  try {
    const answer = await ladder.ask(buildReviewPrompt(tale, notes), (a) => {
      const listed = claimsOf(a);
      return listed.every((c) => heldBy(c) !== undefined) ? undefined : 'unreadable';
    });
    claims = claimsOf(answer);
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
