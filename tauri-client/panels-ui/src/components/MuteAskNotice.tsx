import { useEffect } from 'react';

import { useNow } from '../hooks/useNow.js';
import { ASK_SHOW_MS, askResult, askText } from '../lib/muteRequest.js';
import { useMuteAskStore } from '../lib/muteAskStore.js';
import { useTableStore } from '../lib/tableStore.js';

/** For the DM: whether the "ask to mute" landed. The only proof there is is the player's own audio state flipping. */
export function MuteAskNotice() {
  const ask = useMuteAskStore((s) => s.ask);
  const clear = useMuteAskStore((s) => s.clear);
  const muted = useTableStore(
    (s) => s.members.find((m) => m.userId === ask?.userId)?.muted ?? false,
  );
  const now = useNow(ask !== null, 500);
  const waited = ask ? now - ask.at : 0;
  useEffect(() => {
    if (ask && waited >= ASK_SHOW_MS) clear();
  }, [ask, waited, clear]);
  if (!ask) return null;
  const result = askResult(muted, waited);
  return (
    <div className="vtt-aside vtt-ask" role="status" data-result={result}>
      <span className="vtt-aside-text">{askText(ask.name, result)}</span>
    </div>
  );
}
