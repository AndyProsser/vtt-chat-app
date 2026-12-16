import { useEffect } from 'react';

import { unreadHandoutCount } from '../lib/handoutReads.js';
import { useHandoutReads } from '../lib/handoutReadStore.js';
import type { Handout } from '../types/index.js';
import { useCampaignQuery } from './useCampaignQuery.js';

/** How many handouts this player has not read yet (for the Handouts icon). The DM has none: the server calls theirs read. */
export function useUnreadHandouts(): number {
  const { data, reload } = useCampaignQuery<{ handouts: Handout[] }>('handouts', ['handout.']);
  const rev = useHandoutReads((s) => s.rev);
  useEffect(() => {
    if (rev > 0) reload();
  }, [rev, reload]);
  // A handout read on another device (the phone) sends no live signal, so look again when the window is focused.
  // No timer: the app stays quiet while hidden.
  useEffect(() => {
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);
  return unreadHandoutCount(data?.handouts ?? []);
}
