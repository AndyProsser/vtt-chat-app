import type { HandoutItem as Handout } from '../../types/phone.js';

/**
 * How a handout is organised and shared, as pure functions. An older server omits the fields added in protocol 5
 * (`tags`, `recipients`, `pinned`, `archived`), so every reader here treats a missing one as empty or false.
 * (This is the phone's copy of `tauri-client/panels-ui/src/lib/handoutList.ts`; keep the two in step.)
 */

export type ShareState = 'none' | 'some' | 'all';

/** Who has it: nobody (a draft only the DM sees), chosen players, or the whole party. */
export function shareState(h: Pick<Handout, 'visibility'>): ShareState {
  return h.visibility === 'all' ? 'all' : h.visibility === 'some' ? 'some' : 'none';
}

/** The recipient list after the DM ticks or unticks one player. */
export function toggleRecipient(current: readonly string[], userId: string): string[] {
  return current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId];
}

export type HandoutFilter = 'all' | 'pinned' | 'hidden' | 'private' | 'party';

/** The filters a person is offered: players have no "Hidden" (they never see a draft). */
export function filtersFor(isDm: boolean): HandoutFilter[] {
  return isDm
    ? ['all', 'pinned', 'hidden', 'private', 'party']
    : ['all', 'pinned', 'private', 'party'];
}

const FILTER_STATE: Partial<Record<HandoutFilter, ShareState>> = {
  hidden: 'none',
  private: 'some',
  party: 'all',
};

export interface HandoutView {
  filter: HandoutFilter;
  tag: string | null;
  query: string;
}

/**
 * The list as shown: pinned first, then the rest, then the archived ones (which only the Archived section
 * shows, but which a search still finds). Archived never appears among the first two groups.
 */
export function splitHandouts(
  list: readonly Handout[],
  { filter, tag, query }: HandoutView,
): { pinned: Handout[]; rest: Handout[]; archived: Handout[] } {
  const needle = query.trim().toLowerCase();
  const wanted = FILTER_STATE[filter];
  const kept = list.filter((h) => {
    if (filter === 'pinned' && !h.pinned) return false;
    if (wanted && shareState(h) !== wanted) return false;
    if (tag && !(h.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase())) return false;
    if (!needle) return true;
    return [h.title, h.body ?? '', ...(h.tags ?? [])].some((s) => s.toLowerCase().includes(needle));
  });
  return {
    // The welcome handout leads the pinned ones; the rest keep the order they came in.
    pinned: [
      ...kept.filter((h) => h.pinned && !h.archived && h.welcome),
      ...kept.filter((h) => h.pinned && !h.archived && !h.welcome),
    ],
    rest: kept.filter((h) => !h.pinned && !h.archived),
    archived: kept.filter((h) => h.archived),
  };
}

/** Every tag in use, sorted and unique, for the filter row. */
export function allTags(list: readonly Handout[]): string[] {
  return [...new Set(list.flatMap((h) => h.tags ?? []))].sort();
}

/** The DM's tag field ("#map #act1", or "map, act1") as the tag list the server keeps. */
export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#+/, '').toLowerCase())
        .filter(Boolean),
    ),
  ];
}

/** Who has it, in words (read-only on the phone). Only the DM is told how many; a player is told no more. */
export function shareLabel(h: Pick<Handout, 'visibility' | 'recipients'>, isDm: boolean): string {
  const state = shareState(h);
  if (state === 'all') return 'Shared with the party';
  if (!isDm) return 'Shared with you';
  if (state === 'none') return 'Not shared';
  const n = (h.recipients ?? []).length;
  return `Shared with ${n} player${n === 1 ? '' : 's'}`;
}
