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

/**
 * The characters' hooks, and a nudge about a thin one, on the Game Master's brief as it is read. Like the state, never
 * stored: hooks are the secrets themselves.
 */
export function withHooks(
  summaries: StoredSummary[],
  hooks: readonly { name: string; hooks: readonly string[] }[],
  nudge?: string,
  waiting: readonly { name: string; count: number }[] = [],
): StoredSummary[] {
  const lines = hooks.flatMap((c) => c.hooks.map((h) => `${c.name}: ${h.replace(/\s+/g, ' ')}`));
  if (nudge)
    lines.push(
      `${nudge} has little written on their sheet: a line or two from their player would help the bard.`,
    );
  const todo = waiting.map(
    (c) =>
      `${c.name}: ${c.count} portrait line${c.count === 1 ? '' : 's'} to accept or remove (click their picture at the table). The bard leaves ${c.count === 1 ? 'it' : 'them'} out until then.`,
  );
  const block = (title: string, items: readonly string[]) =>
    items.length ? `\n\n## ${title}\n${items.map((l) => `- ${l}`).join('\n')}` : '';
  const section = block('Waiting for you', todo) + block('Character hooks', lines);
  if (!section) return summaries;
  return summaries.map((s) => (s.kind === 'dm-only' ? { ...s, text: s.text + section } : s));
}
