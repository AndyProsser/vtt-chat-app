import { useCallback, useSyncExternalStore } from 'react';

import { STORAGE_KEYS } from '../consts/storage.js';
import { readAlwaysPopout } from '../lib/popoutPref.js';

function subscribe(notify: () => void): () => void {
  const on = (e: StorageEvent) => e.key === STORAGE_KEYS.alwaysPopout && notify();
  window.addEventListener('storage', on);
  window.addEventListener('vtt:popout-pref', notify);
  return () => {
    window.removeEventListener('storage', on);
    window.removeEventListener('vtt:popout-pref', notify);
  };
}

/** "Always pop screens out" (Settings, Appearance): kept on this device; every window follows a change. */
export function useAlwaysPopout(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, readAlwaysPopout, () => false);
  const set = useCallback((next: boolean) => {
    try {
      localStorage.setItem(STORAGE_KEYS.alwaysPopout, next ? '1' : '0');
    } catch {
      /* a convenience; not remembered */
    }
    window.dispatchEvent(new Event('vtt:popout-pref'));
  }, []);
  return [on, set];
}
