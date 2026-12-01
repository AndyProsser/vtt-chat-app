import { useCallback, useEffect, useState } from 'react';

import { parseRecent, pushRecent } from '../lib/recentSounds.js';

const key = (campaignId: string) => `vtt.recent.${campaignId}`;

function read(campaignId: string | null): string[] {
  try {
    return campaignId ? parseRecent(localStorage.getItem(key(campaignId))) : [];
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
      if (campaignId && e.key === key(campaignId)) setRecent(read(campaignId));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [campaignId]);
  const add = useCallback(
    (soundId: string) => {
      if (!campaignId) return;
      const next = pushRecent(read(campaignId), soundId);
      try {
        localStorage.setItem(key(campaignId), JSON.stringify(next));
      } catch {
        /* remembering is a convenience */
      }
      setRecent(next);
    },
    [campaignId],
  );
  return { recent, add };
}
