import { Pause, Play } from 'lucide-react';

import { ToolButton } from '../ToolButton.js';

/** A slider over the campaign's sessions, with play. */
export function MapTimeline({
  session,
  sessions,
  playing,
  onSession,
  onToggle,
}: {
  session: number;
  sessions: number;
  playing: boolean;
  onSession: (n: number) => void;
  onToggle: () => void;
}) {
  return (
    <div className="vtt-map-timeline">
      <ToolButton label={playing ? 'Pause the timeline' : 'Play the timeline'} onClick={onToggle}>
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </ToolButton>
      <input
        type="range"
        aria-label="Session"
        min={1}
        max={sessions}
        step={1}
        value={session}
        onChange={(e) => onSession(Number(e.target.value))}
      />
      <span className="vtt-muted">
        Session {session} of {sessions}
      </span>
    </div>
  );
}
