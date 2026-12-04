import { useEffect, useRef } from 'react';

import { asideInfo } from '../lib/aside.js';
import { useTableStore } from '../lib/tableStore.js';
import { voiceEffectSet } from '../lib/tauriBridge.js';

/**
 * For the DM: when a private talk begins, the character voice goes back to normal, so the player in it hears the DM
 * and not a character. (The server refuses new effects while the talk lasts; only the running scene carries on.)
 * Renders nothing; it lives in the main window, which is always mounted, so it works with the sound drawer closed.
 */
export function AsideEffectsOff({ selfId }: { selfId: string | null }) {
  const view = useTableStore((s) => s.parties);
  const members = useTableStore((s) => s.members);
  const inTalk = asideInfo(view, members, selfId)?.role === 'dm';
  const was = useRef(false);
  useEffect(() => {
    if (inTalk && !was.current) void voiceEffectSet('normal').catch(() => undefined);
    was.current = inTalk;
  }, [inTalk]);
  return null;
}
