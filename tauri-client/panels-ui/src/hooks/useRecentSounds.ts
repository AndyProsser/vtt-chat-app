import { useCallback, useEffect, useState } from 'react';

import { recentSoundsKey } from '../consts/storage.js';
import { parseRecent, pushRecent } from '../lib/recentSounds.js';

function read(campaignId: string | null): string[] {
  try {
    return campaignId ? parseRecent(localStorage.getItem(recentSoundsKey(campaignId))) : [];
  } catch {
    return [];
  }
}

/**
 * The last 20 sounds played at this table, kept on this device only (no server, no wire). The deck and
 * the soundboard panel are separate windows, so a change in one reaches the other through `storage`.
 */
export function useRecentSounds(campaignId: string | null) {
  const [recent, setRecent] = useState<string[]>(() => read(campaignId));
  useEffect(() => {
    setRecent(read(campaignId));
    const onStorage = (e: StorageEvent) => {
      if (campaignId && e.key === recentSoundsKey(campaignId)) setRecent(read(campaignId));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [campaignId]);
  const add = useCallback(
    (soundId: string) => {
      if (!campaignId) return;
      const next = pushRecent(read(campaignId), soundId);
      try {
        localStorage.setItem(recentSoundsKey(campaignId), JSON.stringify(next));
      } catch {
        /* remembering is a convenience */
      }
      setRecent(next);
    },
    [campaignId],
  );
  return { recent, add };
}
