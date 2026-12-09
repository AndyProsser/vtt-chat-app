import { STORAGE_KEYS } from '../consts/storage.js';

/**
 * Recall opens things at a place: a PDF at a page, a transcript at a time, the Notes at an attachment. The window that
 * shows them is another window with no channel from Recall, so the request is left in storage (shared by every window
 * of the app) for the window to read, whether it was already open or is just opening, and is used up by being read.
 * One request of each kind is waiting at a time (so a PDF page and the attachment to open it in can both be asked
 * for); it goes stale after 15 seconds.
 */
export type ViewKind = 'pdf' | 'transcript' | 'notes-file';

interface Request {
  kind: ViewKind;
  key: string;
  value: number | string;
  at: number;
}

const FRESH_MS = 15_000;
/**
 * The window the person is looking at answers a request. The Campaign panel can be open in the main window and
 * popped out at once, and both would read the same request: the one that wins the race is not always the one that
 * was asked to open (Andy, 2026-12-09). A window that is not in front leaves the request for when it is.
 */
export const answersRequests = (): boolean => document.hasFocus();
const slot = (kind: ViewKind): string => `${STORAGE_KEYS.viewRequest}.${kind}`;

export function requestView(kind: ViewKind, key: string, value: number | string): void {
  try {
    const r: Request = { kind, key, value, at: Date.now() };
    localStorage.setItem(slot(kind), JSON.stringify(r));
  } catch {
    /* storage unavailable: the window opens at its start */
  }
}

function read(kind: ViewKind, key: string, now: number): Request | undefined {
  try {
    const raw = localStorage.getItem(slot(kind));
    if (!raw) return undefined;
    const r = JSON.parse(raw) as Partial<Request>;
    return r.kind === kind &&
      r.key === key &&
      (typeof r.value === 'number' || typeof r.value === 'string') &&
      typeof r.at === 'number' &&
      now - r.at < FRESH_MS
      ? (r as Request)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a recent request of this kind and key is waiting (not used up). */
export const viewRequestWaiting = (kind: ViewKind, key: string, now = Date.now()): boolean =>
  read(kind, key, now) !== undefined;

/** The value asked for, if a request of this kind and key is waiting and recent; reading it uses it up. */
export function takeView(
  kind: ViewKind,
  key: string,
  now = Date.now(),
): number | string | undefined {
  const r = answersRequests() ? read(kind, key, now) : undefined;
  if (!r) return undefined;
  try {
    localStorage.removeItem(slot(kind));
  } catch {
    /* ignore */
  }
  return r.value;
}

/** Calls `onRequest` when a request of this kind and key arrives from another window. */
export function watchView(kind: ViewKind, key: string, onRequest: () => void): () => void {
  const listener = (e: StorageEvent) => {
    if (e.key === slot(kind) && e.newValue && viewRequestWaiting(kind, key)) onRequest();
  };
  // A window that was behind when the request came reads it when it is brought to the front.
  const onFocus = () => viewRequestWaiting(kind, key) && onRequest();
  window.addEventListener('storage', listener);
  window.addEventListener('focus', onFocus);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener('focus', onFocus);
  };
}

/** The index of the row to show for time `at`: the last one starting at or before it (the first, if none does). */
export function rowAt(starts: readonly number[], at: number): number {
  let found = 0;
  starts.forEach((s, i) => {
    if (s <= at) found = i;
  });
  return found;
}
