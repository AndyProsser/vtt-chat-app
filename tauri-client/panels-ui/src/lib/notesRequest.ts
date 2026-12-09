import { STORAGE_KEYS } from '../consts/storage.js';

import { answersRequests } from './viewRequest.js';

/**
 * Recall opens DM Notes at a heading. The Campaign window is another window with no channel from Recall, so the
 * request is left in storage (shared by every window of the app), as `/take` does for the inventory tab. The
 * Campaign window reads it whether it was already open or is just opening, and the Notes page uses it up.
 */
export function requestNotesHeading(heading: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.notesHeading, JSON.stringify({ heading, at: Date.now() }));
  } catch {
    /* storage unavailable: Notes opens at the top */
  }
}

const FRESH_MS = 15_000;

function read(now: number): { heading: string } | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.notesHeading);
    if (!raw) return undefined;
    const r = JSON.parse(raw) as { heading?: unknown; at?: unknown };
    return typeof r.heading === 'string' && typeof r.at === 'number' && now - r.at < FRESH_MS
      ? { heading: r.heading }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a recent request is waiting (not used up): the Campaign window opens on Notes for it. */
export const notesRequestWaiting = (now = Date.now()): boolean => read(now) !== undefined;

/** The heading asked for, if a request is waiting and recent; it is used up by being read ('' is the page's top). */
export function takeNotesHeading(now = Date.now()): string | undefined {
  const r = answersRequests() ? read(now) : undefined;
  if (r) {
    try {
      localStorage.removeItem(STORAGE_KEYS.notesHeading);
    } catch {
      /* ignore */
    }
  }
  return r?.heading;
}

/** Calls `onRequest` when a request arrives from another window. */
export function watchNotesRequests(onRequest: () => void): () => void {
  const listener = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.notesHeading && e.newValue) onRequest();
  };
  const onFocus = () => notesRequestWaiting() && onRequest();
  window.addEventListener('storage', listener);
  window.addEventListener('focus', onFocus);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener('focus', onFocus);
  };
}

/** The heading in `headings` that a passage's heading names (case and spacing ignored), if any. */
export function findHeading<T extends { text: string }>(
  headings: T[],
  wanted: string,
): T | undefined {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const w = norm(wanted);
  return w ? headings.find((h) => norm(h.text) === w) : undefined;
}
