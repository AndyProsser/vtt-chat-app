import { useEffect } from 'react';

import { markChatRead } from '../lib/phone/phoneApi.js';

/** After a new line arrives while the chat is showing, how long to wait before telling the server it was read. */
export const MARK_READ_DELAY_MS = 3000;

const visible = () => document.visibilityState !== 'hidden';

/**
 * Marks the table's chat read while it is on screen: when it opens, when the page comes back into view, and shortly
 * after a new line arrives while it is showing. A hidden tab marks nothing, so a count never clears for chat nobody saw.
 */
export function useMarkRead(campaignId: string, lineCount: number): void {
  useEffect(() => {
    const mark = () => void markChatRead(campaignId).catch(() => undefined);
    if (visible()) mark();
    const onVisible = () => visible() && mark();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [campaignId]);
  useEffect(() => {
    if (!visible()) return;
    const timer = window.setTimeout(() => {
      if (visible()) void markChatRead(campaignId).catch(() => undefined);
    }, MARK_READ_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [campaignId, lineCount]);
}
