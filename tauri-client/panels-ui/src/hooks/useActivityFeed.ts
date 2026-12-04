import { useEffect } from 'react';

import { useActivityStore } from '../lib/activityStore.js';
import { onSyncEvent } from '../lib/tauriBridge.js';
import type { CampaignSummary } from '../types/index.js';

const KINDS = ['chat', 'whisper', 'recording'] as const;

/**
 * Keeps the per-table counts in step with the server: seeds them from the table list, counts each live `table.activity`
 * (sent only for tables this app is not viewing), and clears the table being read. Call once, from the main window.
 */
export function useActivityFeed(
  tables: readonly CampaignSummary[],
  currentId: string | null,
): void {
  const seed = useActivityStore((s) => s.seed);
  const bump = useActivityStore((s) => s.bump);
  const clear = useActivityStore((s) => s.clear);
  useEffect(() => {
    seed(tables);
    if (currentId) clear(currentId);
  }, [tables, currentId, seed, clear]);
  useEffect(() => {
    const unlisten = onSyncEvent((event) => {
      if (event.t !== 'table.activity') return;
      const d = event.d as { campaignId?: unknown; kind?: unknown } | undefined;
      const kind = KINDS.find((k) => k === d?.kind);
      if (typeof d?.campaignId === 'string' && kind) bump(d.campaignId, kind);
    });
    return () => void unlisten.then((fn) => fn());
  }, [bump]);
}
