import { useEffect, useState } from 'react';

import { keysGet, onKeysChanged, type KeysView } from '../lib/keysBridge.js';

/** The hotkeys, kept current. Undefined until the shell answers, or if it can't. */
export function useKeys(): KeysView | undefined {
  const [view, setView] = useState<KeysView>();
  useEffect(() => {
    let live = true;
    const unlisten = onKeysChanged((next) => setView(next));
    void unlisten
      .then(() => keysGet())
      .then(
        (now) => {
          if (live) setView(now);
        },
        () => undefined,
      );
    return () => {
      live = false;
      void unlisten.then(
        (stop) => stop(),
        () => undefined,
      );
    };
  }, []);
  return view;
}
