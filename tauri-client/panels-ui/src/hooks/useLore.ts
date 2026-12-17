import type { LoreArchive, LoreOverview } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useState } from 'react';

import { accountErrorMessage, campaignApi, onSyncEvent } from '../lib/tauriBridge.js';
import { useAccount } from './useAccount.js';

const NO_ARCHIVE: LoreArchive = { builds: [], sources: [] };

/**
 * The campaign's Lore Import: read on opening and again when the server says it changed (`lore.state`). No timer: while
 * a build runs it is the server that watches it.
 */
export function useLore(): {
  overview: LoreOverview | null;
  /** The builds so far and the archived files; empty on a server that has no archive. */
  archive: LoreArchive;
  reload: () => void;
  build: () => Promise<void>;
  error: string | null;
} {
  const { status } = useAccount();
  const campaignId = status?.campaignId ?? null;
  const [overview, setOverview] = useState<LoreOverview | null>(null);
  const [archive, setArchive] = useState<LoreArchive>(NO_ARCHIVE);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    campaignApi<LoreOverview>('GET', 'lore').then(
      (o) => !cancelled && setOverview(o),
      (e) => !cancelled && setError(accountErrorMessage(e)),
    );
    campaignApi<LoreArchive>('GET', 'lore/archive').then(
      (a) => !cancelled && setArchive(Array.isArray(a?.builds) ? a : NO_ARCHIVE),
      () => !cancelled && setArchive(NO_ARCHIVE),
    );
    return () => {
      cancelled = true;
    };
  }, [campaignId, tick]);

  useEffect(() => {
    const unlisten = onSyncEvent((e) => {
      if (e.t === 'lore.state' && (e.d as { campaignId?: string }).campaignId === campaignId)
        reload();
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [campaignId, reload]);

  const build = useCallback(async () => {
    setError(null);
    try {
      await campaignApi('POST', 'lore/build');
    } catch (e) {
      setError(accountErrorMessage(e));
    }
    reload();
  }, [reload]);

  return { overview, archive, reload, build, error };
}
