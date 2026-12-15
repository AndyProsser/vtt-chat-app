/**
 * What the History screens show of a recorded session, shared by the desktop and phone apps: the session as tabs (The
 * Tale, The Heroes, The Story, The Notes; Andy, 2026-11-23); a title the storyteller gave the session at the top of the
 * tale; and one tidy line in place of a list of kinds. Pure text
 * helpers: they read the summaries the records API already returns, so there is no wire change.
 */

/** The title the storyteller put on the first line of the tale (`# The Weeping Anchor`), and the tale without it. */
export function splitTaleTitle(text: string): { title: string | null; body: string } {
  const lines = text.replace(/^\s+/, '').split('\n');
  const first = lines[0] ?? '';
  const m = /^#{1,3}\s+(.+?)\s*#*\s*$/.exec(first);
  if (!m) return { title: null, body: text.trim() };
  // A title is a few words; a model that put a whole sentence after the # has written a paragraph, not a title.
  const title = (m[1] as string).replace(/^[*_"“‘']+|[*_"”’']+$/g, '').trim();
  if (title.length < 2 || title.length > 80) return { title: null, body: text.trim() };
  return { title, body: lines.slice(1).join('\n').trim() };
}

export type HistoryTabId = 'tale' | 'heroes' | 'story' | 'notes';

export interface HistoryTab<T> {
  id: HistoryTabId;
  label: string;
  items: T[];
}

const TAB_LABELS: Record<HistoryTabId, string> = {
  tale: 'The Tale',
  heroes: 'The Heroes',
  story: 'The Story',
  notes: 'The Notes',
};

/** The tab a summary of this kind is shown on; a kind this build does not know stays with the tale. */
export function historyTabOf(kind: string): HistoryTabId {
  return kind === 'character'
    ? 'heroes'
    : kind === 'chapter'
      ? 'story'
      : kind === 'dm-only' || kind === 'notes'
        ? 'notes'
        : 'tale';
}

/**
 * A session's summaries as tabs (Andy, 2026-11-23, built 2026-11-25): The Tale, The Heroes (one summary for each
 * hero), The Story (the chapters) and The Notes (the DM's brief, then the scribe's notes). One section is
 * shown at a time. A tab with nothing in it is left out, which is how a player never sees The Notes: the server only
 * sends them what they may read. A kind this build does not know stays with the tale rather than vanishing.
 */
export function historyTabs<T extends { kind: string }>(list: readonly T[]): HistoryTab<T>[] {
  const items: Record<HistoryTabId, T[]> = { tale: [], heroes: [], story: [], notes: [] };
  for (const s of list) items[historyTabOf(s.kind)].push(s);
  items.notes.sort((a, b) => Number(a.kind === 'notes') - Number(b.kind === 'notes'));
  return (['tale', 'heroes', 'story', 'notes'] as const)
    .filter((id) => items[id].length > 0)
    .map((id) => ({ id, label: TAB_LABELS[id], items: items[id] }));
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Tale ready · 6 chapters · 4 heroes": what a session holds, from the kinds the viewer may read. */
export function summaryBlurb(kinds: readonly string[]): string {
  const count = (k: string) => kinds.filter((x) => x === k).length;
  const parts: string[] = [];
  if (count('session') > 0) parts.push('Tale ready');
  if (count('chapter') > 0) parts.push(plural(count('chapter'), 'chapter', 'chapters'));
  if (count('character') > 0) parts.push(plural(count('character'), 'hero', 'heroes'));
  return parts.join(' · ');
}

/** "2 chapters · 4 heroes": what a session's tale holds besides the tale itself (nothing for a bare tale). */
export function sessionCounts(kinds: readonly string[]): string {
  return summaryBlurb(kinds)
    .split(' · ')
    .filter((part) => part !== 'Tale ready')
    .join(' · ');
}

export type StatusTone = 'green' | 'amber' | 'red' | 'gray';

/**
 * The one-word status a session's row wears as a coloured pill, in both apps (Andy, 2026-12-15): green when the tale
 * is ready, amber while it is on its way, red when it needs attention, grey when there is nothing to wait for.
 */
export function sessionStatus(item: { status: string; summaries: readonly string[] }): {
  word: string;
  tone: StatusTone;
} {
  switch (item.status) {
    case 'recording':
      return { word: 'Recording', tone: 'red' };
    case 'stopped':
      return { word: 'Waiting', tone: 'amber' };
    case 'processing':
      return { word: 'Processing', tone: 'amber' };
    case 'failed':
      return { word: 'Failed', tone: 'red' };
    case 'processed':
      return item.summaries.includes('session')
        ? { word: 'Ready', tone: 'green' }
        : { word: 'No tale', tone: 'gray' };
    default:
      return { word: item.status.charAt(0).toUpperCase() + item.status.slice(1), tone: 'gray' };
  }
}

/** "2 h 05 min", "45 min", "under a minute"; "still going" with no stop time. */
export function durationLabel(startedAt: number, stoppedAt: number | null): string {
  if (stoppedAt === null) return 'still going';
  const minutes = Math.round(Math.max(0, stoppedAt - startedAt) / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** "Sat, 5 Dec, 9:46 pm": the day and time a session began, in the viewer's own time. */
export function recordedAt(startedAt: number, locale?: string): string {
  return new Date(startedAt).toLocaleString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** What a session's row leads with: its title when it has one (and then the date beside it), otherwise the date. */
export function sessionHeading(
  item: { title?: string | null },
  date: string,
): { heading: string; date: string | null } {
  return item.title ? { heading: item.title, date } : { heading: date, date: null };
}
