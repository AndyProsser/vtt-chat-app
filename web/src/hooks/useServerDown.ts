import { createLinkWatch } from '@vtt-chat-app/shared';
import { useEffect, useState } from 'react';

import { usePhoneStore } from '../lib/phone/phoneStore.js';

/** Whether the live connection has been gone long enough to tell the player the server is out of reach. */
export function useServerDown(): boolean {
  const [down, setDown] = useState(false);
  useEffect(() => {
    const watch = createLinkWatch(setDown);
    watch.report(usePhoneStore.getState().live === 'live');
    const stop = usePhoneStore.subscribe((s, before) => {
      if (s.live !== before.live) watch.report(s.live === 'live');
    });
    return () => {
      stop();
      watch.stop();
    };
  }, []);
  return down;
}
