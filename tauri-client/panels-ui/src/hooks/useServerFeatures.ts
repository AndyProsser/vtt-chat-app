import { ALL_FEATURES, featuresOrAll, type ServerFeatures } from '@vtt-chat-app/shared';

import { useVersionCheck } from './useVersionCheck.js';

/**
 * What the server runs (`features` in `/api/version`). Everything until the server has answered and for a server
 * that says nothing (an older one), so a slow or old server never hides something it has. It rides on the version
 * check, so it is read when the window opens and when voice reconnects, never on a timer.
 */
export function useServerFeatures(): ServerFeatures {
  const check = useVersionCheck();
  return check ? featuresOrAll(check.features) : { ...ALL_FEATURES };
}
