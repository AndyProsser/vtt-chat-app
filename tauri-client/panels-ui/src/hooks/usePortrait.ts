import { serverAtLeast } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useState } from 'react';

import {
  accountErrorMessage,
  portraitCharacters,
  portraitGet,
  type PortraitView,
} from '../lib/tauriBridge.js';
import { useServerFeatures } from './useServerFeatures.js';
import { useVersionCheck } from './useVersionCheck.js';

/** Portraits are written by the AI, on a server from 0.9.3. */
export function usePortraitsAvailable(): boolean {
  const { ai } = useServerFeatures();
  const check = useVersionCheck();
  return ai && serverAtLeast(check?.serverVersion, '0.9.3');
}

/** One character's portrait, read when it is shown; `change` applies a line change and takes the server's answer. */
export function usePortrait(characterId: string | undefined) {
  const available = usePortraitsAvailable();
  const [view, setView] = useState<PortraitView>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    setView(undefined);
    setError(undefined);
    if (!available || !characterId) return;
    let current = true;
    portraitGet(characterId)
      .then((v) => current && setView(v))
      .catch((e: unknown) => current && setError(accountErrorMessage(e)));
    return () => {
      current = false;
    };
  }, [available, characterId]);
  const change = useCallback(async (call: () => Promise<PortraitView>) => {
    try {
      setError(undefined);
      setView(await call());
      return true;
    } catch (e) {
      setError(accountErrorMessage(e));
      return false;
    }
  }, []);
  return { available, view, error, change };
}

/**
 * The portrait a rail member's character has, when the reader may open one: the server lists all of them for the DM and
 * their own for a player.
 */
export function usePortraitCharacter(userId: string, name: string): string | undefined {
  const available = usePortraitsAvailable();
  const [id, setId] = useState<string>();
  useEffect(() => {
    setId(undefined);
    if (!available) return;
    let current = true;
    portraitCharacters()
      .then(({ characters }) => {
        const theirs = characters.filter((c) => c.userId === userId);
        if (current) setId(theirs.find((c) => c.name === name)?.id);
      })
      .catch(console.error);
    return () => {
      current = false;
    };
  }, [available, userId, name]);
  return id;
}
