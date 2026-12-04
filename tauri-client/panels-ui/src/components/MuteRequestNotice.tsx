import { MicOff } from 'lucide-react';

import { useMicrophoneStore } from '../lib/microphoneStore.js';
import { muteRequestText } from '../lib/muteRequest.js';
import { useTableStore } from '../lib/tableStore.js';
import { setMicrophoneMuted } from '../lib/tauriBridge.js';

/**
 * Shown to a player whose microphone the DM asked to close: who asked, and one click to unmute. It is only ever a
 * request, so the button is always there and the DM can never unmute anyone. It goes the moment the player unmutes.
 */
export function MuteRequestNotice() {
  const muted = useMicrophoneStore((s) => s.muted);
  const requested = useMicrophoneStore((s) => s.requested);
  const dmName = useTableStore((s) => s.members.find((m) => m.role === 'dm')?.displayName);
  if (!(muted && requested)) return null;
  return (
    <div className="vtt-aside vtt-muted-by" role="status">
      <MicOff size={14} aria-hidden />
      <span className="vtt-aside-text">
        <strong>{muteRequestText(dmName)}.</strong> <span>Unmute when you are back.</span>
      </span>
      <button
        type="button"
        className="vtt-pill"
        onClick={() => void setMicrophoneMuted(false).catch(console.error)}
      >
        Unmute
      </button>
    </div>
  );
}
