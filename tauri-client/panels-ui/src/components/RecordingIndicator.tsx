import { CloudUpload, Circle, Pause, Play, Square } from 'lucide-react';
import { useState } from 'react';

import { useServerDown } from '../hooks/useServerDown.js';
import { useConnected } from '../hooks/useConnected.js';
import { useDmAwaySince } from '../hooks/useDmAwaySince.js';
import { useNow } from '../hooks/useNow.js';
import { dmAwayLongEnough } from '../lib/dmAway.js';
import { recordingBar } from '../lib/recordingBar.js';
import { recordingControl } from '../lib/tauriBridge.js';
import { useTableStore } from '../lib/tableStore.js';
import type { RecordingAction } from '../types/index.js';
import { ConnectPrompt } from './ConnectPrompt.js';
import { ToolButton } from './ToolButton.js';

const CONTROL: Record<RecordingAction, { label: string; icon: typeof Pause }> = {
  start: { label: 'Start recording', icon: Circle },
  pause: { label: 'Pause recording', icon: Pause },
  resume: { label: 'Resume recording', icon: Play },
  stop: { label: 'Stop recording', icon: Square },
};

/**
 * REC state and timer for everyone; the DM also gets the controls, and so does any player once the DM
 * has been disconnected longer than the grace period. The timer ticks only while recording.
 */
export function RecordingIndicator({ dm }: { dm: boolean }) {
  const recording = useTableStore((s) => s.recording);
  const connected = useConnected();
  const down = useServerDown();
  const [asking, setAsking] = useState(false);
  const now = useNow(recording !== null);
  const awaySince = useDmAwaySince();
  const stepIn =
    !dm && recording !== null && dmAwayLongEnough(awaySince, now, recording.graceSeconds);
  const bar = recordingBar(recording, dm, now, stepIn);
  return (
    <>
      {bar.visible && (
        <span
          className={bar.paused ? 'vtt-rec vtt-rec-paused' : 'vtt-rec'}
          role="status"
          title={`${bar.paused ? 'Recording paused' : 'Recording'}. ${bar.notice ?? ''}`}
          aria-label={`${bar.paused ? 'Recording paused' : 'Recording'} ${bar.label}`}
        >
          {/* A red dot (hollow when paused) and the time: no "REC" word, to leave the bar its room. */}
          <span className="vtt-rec-dot" aria-hidden />
          <span aria-hidden>{bar.label}</span>
        </span>
      )}
      {bar.offsite && (
        <span
          className="vtt-rec-offsite"
          role="img"
          aria-label={bar.notice ?? ''}
          title={bar.notice ?? ''}
        >
          <CloudUpload size={14} />
        </span>
      )}
      {bar.actions.map((action) => {
        const { label, icon: Icon } = CONTROL[action];
        return (
          <ToolButton
            key={action}
            label={label}
            danger={action === 'start'}
            disabled={down}
            {...(action === 'start' && !connected
              ? {
                  label: 'Start recording (connect to voice first)',
                  className: 'vtt-tool-dim',
                }
              : {})}
            onClick={() => {
              if (action === 'start' && !connected) return setAsking(true);
              void recordingControl(action).catch(console.error);
            }}
          >
            <Icon size={14} />
          </ToolButton>
        );
      })}
      <ConnectPrompt
        open={asking}
        onOpenChange={setAsking}
        reason="A recording needs you in the voice channel."
      />
    </>
  );
}
