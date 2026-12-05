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

export const mergeHybrid = (
  lists: { vector: string[]; text: string[] },
  limit = RECALL_MAX_PASSAGES,
): string[] =>
  rrf([lists.vector, lists.text])
    .slice(0, limit)
    .map((x) => x.id);
