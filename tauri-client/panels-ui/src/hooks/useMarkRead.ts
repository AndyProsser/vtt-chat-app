import { useEffect } from 'react';

import { useTableStore } from '../lib/tableStore.js';
import { campaignApi } from '../lib/tauriBridge.js';
import { isPageVisible, watchPageVisibility } from '../lib/pageVisibility.js';

/** After a new line arrives while the chat is on screen, how long to wait before telling the server it was read. */
export const MARK_READ_DELAY_MS = 3000;

/**
 * Marks the table's chat read while it is on screen: when it opens, when the window comes back into view, and shortly
 * after a new line arrives while it is showing. A hidden or closed window marks nothing, so a count does not clear
 * for chat nobody saw.
 */
export function useMarkRead(campaignId: string | null): void {
  const lines = useTableStore((s) => s.chat.length);
  useEffect(() => {
    if (!campaignId) return;
    const mark = () => void campaignApi('POST', 'chat/read').catch(() => undefined);
    if (isPageVisible()) mark();
    return watchPageVisibility(document, (visible) => visible && mark());
  }, [campaignId]);
  useEffect(() => {
    if (!campaignId || !isPageVisible()) return;
    const timer = window.setTimeout(() => {
      if (isPageVisible()) void campaignApi('POST', 'chat/read').catch(() => undefined);
    }, MARK_READ_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [campaignId, lines]);
}
