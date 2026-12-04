import { useEffect, useState } from 'react';

import { updateRequired, type UpdateRequired } from '../lib/updateRequired.js';
import { onSessionSignedOut, type VersionCheck } from '../lib/tauriBridge.js';
import { useVersionCheck } from './useVersionCheck.js';

/**
 * Whether the app must stop and be updated: the version check (at launch and on every reconnect) or a
 * live `update_required` refusal from the server. Quiet, with no timer, like the check it builds on.
 */
export function useUpdateRequired(): {
  kind?: UpdateRequired;
  check?: VersionCheck;
  /** Forget a refusal and look again, once the server has been changed. */
  reset: () => void;
} {
  const [recheck, setRecheck] = useState(0);
  const check = useVersionCheck(recheck);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    const off = onSessionSignedOut((reason) => {
      if (reason === 'incompatible-server') setRefused(true);
    });
    return () => void off.then((fn) => fn());
  }, []);
  const reset = () => {
    setRefused(false);
    setRecheck((n) => n + 1);
  };
  return { kind: updateRequired(check, refused), check, reset };
}
