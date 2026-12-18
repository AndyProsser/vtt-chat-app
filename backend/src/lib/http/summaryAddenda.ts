import type { StoredSummary } from '@vtt-chat-app/ai';
import { exactStateLines, type StateHistory } from '@vtt-chat-app/shared';

/**
 * Joins where the party ended up onto the Game Master's brief (or the scribe's notes) **as it is read**. It is never
 * stored: a retry reads the stored notes back to the bard, and Recall and campaign memory read stored text, so the
 * numbers would reach a tale that way. Only call this for the Game Master.
 */
export function withState(
  summaries: StoredSummary[],
  histories: readonly StateHistory[],
): StoredSummary[] {
  const lines = histories.flatMap(exactStateLines);
  if (lines.length === 0) return summaries;
  const section = `\n\n## Where the party ended up\n${lines.map((l) => `- ${l}`).join('\n')}`;
  // The brief and the notes share the app's Notes tab, so it goes on one of them: the brief, when there is one.
  const on = summaries.some((s) => s.kind === 'dm-only') ? 'dm-only' : 'notes';
  return summaries.map((s) => (s.kind === on ? { ...s, text: s.text + section } : s));
}
