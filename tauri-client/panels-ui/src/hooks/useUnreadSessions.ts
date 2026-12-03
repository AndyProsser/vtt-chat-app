import { useEffect } from 'react';

import type { RecordingItem } from '../lib/history.js';
import { unreadCount } from '../lib/sessionReads.js';
import { useSessionReads } from '../lib/sessionReadStore.js';
import { useCampaignQuery } from './useCampaignQuery.js';

/** How many of the campaign's recorded sessions this person has not read yet (for the History icon). */
export function useUnreadSessions(): number {
  const { data, reload } = useCampaignQuery<{ recordings: RecordingItem[] }>('recordings', [
    'recording.',
  ]);
  const rev = useSessionReads((s) => s.rev);
  useEffect(() => {
    if (rev > 0) reload();
  }, [rev, reload]);
  // A session read on another device (the phone) sends no live signal, so look again when the window is focused.
  // No timer: the app stays quiet while hidden.
  useEffect(() => {
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);
  return unreadCount(data?.recordings ?? []);
}
