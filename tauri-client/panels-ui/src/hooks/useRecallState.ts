import { useEffect } from 'react';

import { recallStateFrom, useRecallStore, type RecallState } from '../lib/recallStore.js';
import { onSyncEvent, panelHydrate } from '../lib/tauriBridge.js';

/** Recall's state for this table, from the last snapshot and later `recall.state` events (no timer: quiet when idle). */
export function useRecallState(): RecallState | null {
  const state = useRecallStore((s) => s.state);
  const setState = useRecallStore((s) => s.setState);
  useEffect(() => {
    let live = true;
    const apply = (event: { t: string; d?: unknown }) => {
      const next = recallStateFrom(event);
      if (next !== undefined && live) setState(next);
    };
    void panelHydrate().then((h) => {
      if (h?.snapshot) apply(h.snapshot);
      for (const e of h?.events ?? []) apply(e);
    });
    const unlisten = onSyncEvent(apply);
    return () => {
      live = false;
      void unlisten.then((fn) => fn());
    };
  }, [setState]);
  return state;
}
