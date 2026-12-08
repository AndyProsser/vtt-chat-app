import { useEffect, useState } from 'react';

import { onTableNotices, tableNoticesGet } from '../lib/tauriBridge.js';
import type { TableNotices } from '../types/tableNotices.js';

const NONE: TableNotices = {
  warning: null,
  offerHangUp: false,
  afterRecording: false,
  offerResume: false,
};

/** The current notices; asked for once as well, because the window may open after the warning began. */
export function useTableNotices(): TableNotices {
  const [notices, setNotices] = useState(NONE);
  useEffect(() => {
    let live = true;
    let heard = false;
    const listening = onTableNotices((next) => {
      heard = true;
      setNotices(next);
    });
    void listening
      .then(() => tableNoticesGet())
      .then((now) => {
        if (live && !heard) setNotices(now);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      void listening.then((stop) => stop()).catch(() => undefined);
    };
  }, []);
  return notices;
}
