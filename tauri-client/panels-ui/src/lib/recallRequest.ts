import { STORAGE_KEYS } from '../consts/storage.js';

/**
 * `/recall <words>` opens Recall already searching. Recall is another window with no channel from the chat, so the words
 * are left in storage (shared by every window of the app), as `/take` does for the inventory tab.
 */
const FRESH_MS = 15_000;

export function requestRecallQuery(query: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.recallQuery, JSON.stringify({ query, at: Date.now() }));
  } catch {
    /* storage unavailable: Recall opens empty */
  }
}

/** The words asked for, if a request is waiting and recent. Reading does not use it up. */
export function peekRecallQuery(now = Date.now()): string | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.recallQuery);
    if (!raw) return undefined;
    const r = JSON.parse(raw) as { query?: unknown; at?: unknown };
    return typeof r.query === 'string' && typeof r.at === 'number' && now - r.at < FRESH_MS
      ? r.query
      : undefined;
  } catch {
    return undefined;
  }
}

/** Calls `onQuery` for a request waiting now, and for each one made while Recall is open. Each is used up. */
export function watchRecallQueries(onQuery: (query: string) => void): () => void {
  const check = () => {
    const query = peekRecallQuery();
    if (query === undefined) return;
    localStorage.removeItem(STORAGE_KEYS.recallQuery);
    onQuery(query);
  };
  check();
  const listener = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.recallQuery && e.newValue) check();
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}
