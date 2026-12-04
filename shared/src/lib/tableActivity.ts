/**
 * Activity on the tables a person is not looking at (0.7.2): a calm count per table and a dot when a recording starts.
 * What is *shown* depends on the person's notification level; the counts themselves come from the server (the table list
 * and `table.activity`), so the level needs no wire.
 */
export type ActivityLevel = 'none' | 'own' | 'default';
export const ACTIVITY_LEVELS: readonly ActivityLevel[] = ['none', 'own', 'default'];
export const DEFAULT_ACTIVITY_LEVEL: ActivityLevel = 'default';

export interface TableActivity {
  /** New public chat lines since this table was last read. */
  chat: number;
  /** New whispers to you since then. */
  whispers: number;
  /** A recording started here while you were elsewhere (live only: not stored by the server). */
  recording: boolean;
}

export type ActivityKind = 'chat' | 'whisper' | 'recording';

/** The count to show on a table: all of it by default, only whispers to you for `own`, nothing for `none`. */
export function shownCount(activity: TableActivity | undefined, level: ActivityLevel): number {
  if (!activity || level === 'none') return 0;
  return level === 'own' ? activity.whispers : activity.chat + activity.whispers;
}

/** Whether the recording dot shows. `none` shows no counts or dots. */
export function showsDot(activity: TableActivity | undefined, level: ActivityLevel): boolean {
  return !!activity?.recording && level !== 'none';
}

/** A count as written on a table: up to 99, then `99+`, and nothing for zero. */
export function activityText(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count > 99 ? '99+' : String(count);
}

/** What the switcher button itself shows: everything on the *other* tables (the one being read is always clear). */
export function totalShown(
  all: Readonly<Record<string, TableActivity>>,
  level: ActivityLevel,
  currentId: string | null,
): number {
  return Object.entries(all).reduce(
    (n, [id, activity]) => (id === currentId ? n : n + shownCount(activity, level)),
    0,
  );
}

/** One `table.activity` event, counted. Returns a new value; an unknown kind (a newer server) changes nothing. */
export function bumpActivity(
  activity: TableActivity | undefined,
  kind: ActivityKind,
): TableActivity {
  const now = activity ?? { chat: 0, whispers: 0, recording: false };
  switch (kind) {
    case 'chat':
      return { ...now, chat: now.chat + 1 };
    case 'whisper':
      return { ...now, whispers: now.whispers + 1 };
    case 'recording':
      return { ...now, recording: true };
    default:
      return now;
  }
}
