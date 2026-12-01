import { useEffect, useRef } from 'react';

import { createHoldPlay, type HoldPlay } from '../lib/holdPlay.js';

/**
 * One hold-to-loop gesture per sound: a press that lasts past a moment loops the sound until it is let go.
 * Release is seen on the window, so letting go off the button (or losing focus) still ends the sound.
 */
export function useHoldPlays<T extends { soundId: string }>(
  onHoldStart: (sound: T, playId: string) => void,
  onHoldEnd: (playId: string) => void,
) {
  const holds = useRef(new Map<string, HoldPlay>());
  useEffect(() => {
    const release = () => holds.current.forEach((h) => h.up());
    window.addEventListener('pointerup', release);
    window.addEventListener('blur', release);
    const all = holds.current;
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('blur', release);
      all.forEach((h) => h.up());
    };
  }, []);
  return (s: T): HoldPlay => {
    let h = holds.current.get(s.soundId);
    if (!h) {
      h = createHoldPlay(
        (playId) => onHoldStart(s, playId),
        (playId) => onHoldEnd(playId),
      );
      holds.current.set(s.soundId, h);
    }
    return h;
  };
}
