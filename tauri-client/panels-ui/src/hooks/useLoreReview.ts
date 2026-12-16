import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useState } from 'react';

import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';

/** The suggestions waiting for the DM, while the review is open. `answer` sends one and reads the list again. */
export function useLoreReview(): {
  items: LoreReviewItem[];
  error: string | null;
  answer: (id: string, a: LoreAnswer) => Promise<void>;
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
      try {
        await campaignApi('POST', `lore/review/${id}`, a);
      } catch (e) {
        setError(accountErrorMessage(e));
      }
      await load();
    },
    [load],
  );

  return { items, error, answer };
}
