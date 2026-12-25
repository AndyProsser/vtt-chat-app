import type { LoreLinkRun } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useState } from 'react';

import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';
import { useAccount } from './useAccount.js';

const POLL_MS = 3000;

/** The campaign's latest "Find links" run. Asked again only while one is going, and never once closed. */
export function useLoreLinks(): {
  run: LoreLinkRun | null;
  going: boolean;
  start: () => Promise<void>;
  error: string | null;
} {
  const { status } = useAccount();
  const campaignId = status?.campaignId ?? null;
  const [run, setRun] = useState<LoreLinkRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const going = run?.status === 'queued' || run?.status === 'running';

  useEffect(() => {
    setRun(null);
    setError(null);
  }, [campaignId]);

  useEffect(() => {
    let cancelled = false;
    campaignApi<{ run: LoreLinkRun | null }>('GET', 'lore/links').then(
      (r) => !cancelled && setRun(r?.run ?? null),
      // A missed poll is tried again by the next one.
      () => !cancelled && setTick((n) => n + 1),
    );
    return () => {
      cancelled = true;
    };
    // `tick` only moves while a run is going.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, going ? tick : 0]);

  useEffect(() => {
    if (!going) return undefined;
    const timer = setTimeout(() => setTick((n) => n + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [going, tick]);

  const start = useCallback(async () => {
    setError(null);
    try {
      setRun((await campaignApi<{ run: LoreLinkRun }>('POST', 'lore/links')).run);
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }, []);

  return { run, going, start, error };
}
