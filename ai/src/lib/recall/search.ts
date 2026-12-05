/**
 * Merging Recall's two ranked lists (meaning and rare words) by reciprocal rank fusion: simple, no weights to tune, and
 * a passage both lists like rises to the top (spike, 2026-12-04: 12 of 14 test searches in the top three).
 */
export const RRF_K = 60;
export const RECALL_MAX_PASSAGES = 10;
export const RECALL_MAX_ENTRIES = 3;
export const RECALL_MIN_QUERY = 3;

/** score = Σ 1/(k + rank), rank from 1; ties keep the order first seen. */
export function rrf(lists: string[][], k = RRF_K): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists)
    list.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1)));
  return [...scores].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}

/** At most this many passages found by meaning alone, listed after every passage that holds the words. */
export const RECALL_MAX_RELATED = 5;

/**
 * Recall reads like a search (Andy, 2026-12-05, after first use on the dev VM): passages that hold the query's words
 * come first, ranked by both lists together, then a few found by meaning alone ("trader" finding "peddler"). Meaning
 * alone always has a nearest neighbour, and nomic's similarities sit in a narrow band (unrelated 0.55-0.61, a right
 * answer 0.57-0.70 on the dev VM's 144 passages), so no score cut-off separates them: the order and the cap do.
 */
export function mergeHybrid(
  lists: { vector: string[]; text: string[] },
  limit = RECALL_MAX_PASSAGES,
): { words: string[]; related: string[] } {
  const hasWords = new Set(lists.text);
  const ranked = rrf([lists.vector, lists.text]).map((x) => x.id);
  const words = ranked.filter((id) => hasWords.has(id)).slice(0, limit);
  const related = ranked
    .filter((id) => !hasWords.has(id))
    .slice(0, Math.min(RECALL_MAX_RELATED, limit - words.length));
  return { words, related };
}
