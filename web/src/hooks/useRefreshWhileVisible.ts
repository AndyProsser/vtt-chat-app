import { useEffect, useRef } from 'react';

/**
 * Calls `refresh` when the page comes back into view or the window is focused, and, if `everyMs` is given, on that
 * interval while the page is visible. For numbers another device can change without telling this one (a session read
 * on the desktop app): the server sends no live signal for them, so look again when someone is looking.
 */
export function useRefreshWhileVisible(refresh: () => void, everyMs?: number): void {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const visible = () => document.visibilityState !== 'hidden';
    const now = () => {
      if (visible()) latest.current();
    };
    document.addEventListener('visibilitychange', now);
    window.addEventListener('focus', now);
    const timer = everyMs ? window.setInterval(now, everyMs) : undefined;
    return () => {
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('focus', now);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [everyMs]);
}
