import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useState } from 'react';

import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';

/** The suggestions waiting for the DM, while the review is open. `answer` sends one and reads the list again. */
export function useLoreReview(): {
  items: LoreReviewItem[];
  error: string | null;
  /** Sends one answer and reads the list again; false when the server refused it (the reason is in `error`). */
  answer: (id: string, a: LoreAnswer) => Promise<boolean>;
} {
  const [items, setItems] = useState<LoreReviewItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems((await campaignApi<{ items: LoreReviewItem[] }>('GET', 'lore/review')).items);
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const answer = useCallback(
    async (id: string, a: LoreAnswer) => {
      setError(null);
      let ok = true;
      try {
        await campaignApi('POST', `lore/review/${id}`, a);
      } catch (e) {
        ok = false;
        setError(accountErrorMessage(e));
      }
      await load();
      return ok;
    },
    [load],
  );

  return { items, error, answer };
}
