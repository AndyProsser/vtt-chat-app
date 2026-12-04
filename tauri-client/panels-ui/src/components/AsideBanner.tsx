import { Lock } from 'lucide-react';

import { asideClock, asideInfo, asideText } from '../lib/aside.js';
import { useNow } from '../hooks/useNow.js';
import { useTableStore } from '../lib/tableStore.js';
import { syncCommand } from '../lib/tauriBridge.js';

/**
 * Shown to the whole table while the DM talks privately with one player, so nobody wonders why the DM went quiet:
 * the DM and that player see their own side, everyone else sees who is being spoken to. The DM and the player in it get the button that ends it, and everyone sees how long it has run.
 */
export function AsideBanner({ selfId }: { selfId: string | null }) {
  const view = useTableStore((s) => s.parties);
  const members = useTableStore((s) => s.members);
  const info = asideInfo(view, members, selfId);
  // The clock ticks only while a talk is on and the window is showing (a hidden window has no timer).
  const now = useNow(info !== undefined);
  if (!info) return null;
  const { title, detail } = asideText(info);
  return (
    <div className="vtt-aside" role="status" data-role={info.role}>
      <Lock size={14} aria-hidden />
      <span className="vtt-aside-text">
        <strong>{title}</strong> <span>{detail}</span>
      </span>
      <span className="vtt-aside-clock" aria-label="Time in the private talk">
        {asideClock(info.startedAt, now)}
      </span>
      {info.canEnd && (
        <button
          type="button"
          className="vtt-pill"
          onClick={() => void syncCommand('party.aside', { userId: null }).catch(() => undefined)}
        >
          End
        </button>
      )}
    </div>
  );
}
