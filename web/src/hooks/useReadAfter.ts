import { useEffect, useRef } from 'react';

/** A session counts as read once it has been open this long: a glance while scrolling does not. */
export const READ_AFTER_MS = 5000;

/**
 * Calls `onRead(id)` once `id` has stayed open for `ms`. Opening another one (or closing it, or leaving the screen)
 * before then cancels it, and the count starts again for the next. (This is a copy of `tauri-client/panels-ui/src/hooks/useReadAfter.ts`; keep the two in step.)
 */
export function useReadAfter(
  openId: string | undefined,
  onRead: (id: string) => void,
  ms: number = READ_AFTER_MS,
): void {
  const latest = useRef(onRead);
  latest.current = onRead;
  useEffect(() => {
    if (!openId) return;
    const timer = setTimeout(() => latest.current(openId), ms);
    return () => clearTimeout(timer);
  }, [openId, ms]);
}
