import { useCallback, useEffect, useState } from 'react';

import { pinsKey } from '../consts/storage.js';
import { chooseFavourites, emptyPrefs, readPrefs, type SoundPrefs } from '../lib/soundPrefs.js';
import { togglePin } from '../lib/stingers.js';
import { campaignApi } from '../lib/tauriBridge.js';
import { useCampaignQuery } from './useCampaignQuery.js';

const SYNCED_KEY = 'vtt.sound-prefs-synced';

function readLocal(campaignId: string | null): string[] | undefined {
  if (!campaignId) return undefined;
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(pinsKey('stingers', campaignId)) ?? 'null',
    );
    return Array.isArray(parsed) && parsed.every((p) => typeof p === 'string') ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const isSynced = (): boolean => {
  try {
    return localStorage.getItem(SYNCED_KEY) === '1';
  } catch {
    return false;
  }
};
const markSynced = (): void => {
  try {
    localStorage.setItem(SYNCED_KEY, '1');
  } catch {
    /* not remembering is acceptable: the server list still wins when it has favourites */
  }
};

/**
 * The DM's favourite stingers, kept on the server so they follow the account to every device (protocol 5). The
 * 0.6.7 Favourites card is unchanged. Pins this machine kept per campaign before are uploaded once, the first
 * time the server has none, so nothing is lost by updating.
 */
export function useFavourites(campaignId: string | null, fallback: string[]) {
  const query = useCampaignQuery<SoundPrefs>('soundboard/prefs', ['sound.prefs']);
  const { reload } = query;
  const data = readPrefs(query.data);
  const [optimistic, setOptimistic] = useState<string[]>();
  const chosen = chooseFavourites({
    server: data,
    synced: isSynced(),
    local: readLocal(campaignId),
    fallback,
  });
  const pins = optimistic ?? chosen.pins;

  const save = useCallback(
    async (favourites: string[]) => {
      await campaignApi('PUT', 'soundboard/prefs', {
        favourites,
        hotSlots: data?.hotSlots ?? emptyPrefs().hotSlots,
      });
      markSynced();
      setOptimistic(undefined);
      reload();
    },
    [data, reload],
  );

  const upload = chosen.upload;
  const uploadPins = chosen.pins;
  useEffect(() => {
    if (upload) void save(uploadPins).catch(() => undefined);
    // Only when the decision itself changes: once uploaded, the server has them and `upload` turns false.
  }, [upload]);

  const toggle = useCallback(
    (soundId: string) => {
      const next = togglePin(pins, soundId);
      setOptimistic(next);
      void save(next).catch(() => setOptimistic(undefined));
    },
    [pins, save],
  );
  return { pins, toggle };
}
