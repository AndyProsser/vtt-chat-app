import { createLinkWatch } from '@vtt-chat-app/shared';
import { useEffect } from 'react';

import { useServerStore } from '../lib/serverStore.js';
import { onSyncConnection, syncConnected } from '../lib/tauriBridge.js';

/** Follows the app's connection to the server. Mounted once, with the table. */
export function useServerLink(): void {
  useEffect(() => {
    let live = true;
    let heard = false;
    let unlisten: (() => void) | undefined;
    const watch = createLinkWatch((down) => useServerStore.getState().setDown(down));
    void onSyncConnection((up) => {
      heard = true;
      watch.report(up);
    })
      .then(async (stop) => {
        if (!live) return stop();
        unlisten = stop;
        // Started with the server already down: nothing will be announced, so ask.
        const up = await syncConnected();
        if (live && !heard) watch.report(up);
      })
      .catch(console.error);
    return () => {
      live = false;
      unlisten?.();
      watch.stop();
      useServerStore.getState().setDown(false);
    };
  }, []);
}
