import { useEffect, useState } from 'react';

import { PLAY_STEP_MS } from '../consts/map.js';
import { watchPageVisibility } from '../lib/pageVisibility.js';

/** The map's place on the campaign's timeline: the newest session until it is moved or played. */
export function useMapPlay(sessions: number) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const session = Math.min(chosen ?? sessions, sessions);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setChosen((n) => (n ?? sessions) + 1), PLAY_STEP_MS);
    const unwatch = watchPageVisibility(document, (visible) => !visible && setPlaying(false));
    return () => {
      clearInterval(timer);
      unwatch();
    };
  }, [playing, sessions]);

  useEffect(() => {
    if (playing && session >= sessions) setPlaying(false);
  }, [playing, session, sessions]);

  return {
    session,
    playing,
    setSession: (n: number) => {
      setPlaying(false);
      setChosen(n);
    },
    toggle: () => {
      if (!playing && session >= sessions) setChosen(1);
      setPlaying(!playing);
    },
  };
}
