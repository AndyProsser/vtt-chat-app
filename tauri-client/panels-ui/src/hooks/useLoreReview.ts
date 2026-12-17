import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useState } from 'react';

import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';
import type { GmNotesData } from '../types/index.js';

/** The suggestions waiting for the DM, while the review is open. `answer` sends one and reads the list again. */
export function useLoreReview(): {
  items: LoreReviewItem[];
  /** The DM's notes as they are now: read with the list, so a section changed meanwhile shows as out of date. */
  noteBody: string;
  error: string | null;
  /** Sends one answer and reads the list again; false when the server refused it (the reason is in `error`). */
  answer: (id: string, a: LoreAnswer) => Promise<boolean>;
} {
  const [items, setItems] = useState<LoreReviewItem[]>([]);
  const [noteBody, setNoteBody] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [review, notes] = await Promise.all([
        campaignApi<{ items: LoreReviewItem[] }>('GET', 'lore/review'),
        campaignApi<GmNotesData>('GET', 'gm/notes'),
      ]);
      setItems(review.items);
      setNoteBody(notes.body);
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

  return { items, noteBody, error, answer };
}
