import type { LoreLinkRun } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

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
  const goingRef = useRef(going);
  goingRef.current = going;

  useEffect(() => {
    setRun(null);
    setError(null);
  }, [campaignId]);

  // Read on opening, then every few seconds while a run is going. A read that fails is tried again at the next turn.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => void (timer = setTimeout(() => setTick((n) => n + 1), POLL_MS));
    campaignApi<{ run: LoreLinkRun | null }>('GET', 'lore/links').then(
      (r) => {
        if (cancelled) return;
        const next = r?.run ?? null;
        setRun(next);
        if (next?.status === 'queued' || next?.status === 'running') again();
      },
      () => {
        if (!cancelled && goingRef.current) again();
      },
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [campaignId, tick]);

  const start = useCallback(async () => {
    setError(null);
    try {
      setRun((await campaignApi<{ run: LoreLinkRun }>('POST', 'lore/links')).run);
      setTick((n) => n + 1);
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }, []);

  return { run, going, start, error };
}
