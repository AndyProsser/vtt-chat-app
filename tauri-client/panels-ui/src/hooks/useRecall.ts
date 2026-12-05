import type { RecallResult } from '@vtt-chat-app/shared';
import { useEffect, useRef, useState } from 'react';

import { recallSearch } from '../lib/tauriBridge.js';

/** Search as the DM types (design: debounced 250 ms, at least 3 characters). */
export const RECALL_DEBOUNCE_MS = 250;
export const RECALL_MIN_CHARS = 3;
export type RecallWhen = 'all' | 'last3' | 'last10';

/**
 * The DM's Recall search. A newer query always wins: an older answer arriving late is dropped, so the list never jumps
 * back to what was typed before.
 */
export function useRecall(query: string, when: RecallWhen) {
  const [result, setResult] = useState<RecallResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  useEffect(() => {
    const q = query.trim();
    const ticket = ++latest.current;
    if ([...q].length < RECALL_MIN_CHARS) {
      setResult(null);
      setError(null);
      return;
    }
    const timer = setTimeout(() => {
      recallSearch(q, when)
        .then((r) => {
          if (ticket === latest.current) {
            setResult(r);
            setError(null);
          }
        })
        .catch((e: unknown) => {
          if (ticket === latest.current)
            setError((e as { message?: string })?.message ?? 'Recall could not search just now.');
        });
    }, RECALL_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, when]);
  return { result, error };
}
