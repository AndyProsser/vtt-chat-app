import type { TableRules } from '@vtt-chat-app/shared';

/** What the server knows of an open recording, for its own pause and stop rules (0.8.1). Epoch ms. */
export interface RecordingTiming {
  paused: boolean;
  startedAt: number;
  pausedAt: number;
  /** When capture last began: the start, or the latest resume. */
  capturingSince: number;
}

export type AutoReason = 'quiet' | 'paused-too-long' | 'too-long';
export type RecordingDue = { action: 'pause' | 'stop'; reason: AutoReason } | null;

/** Whether a recording nobody is tending is due to pause or stop. A rule set to 0 never fires. */
export function recordingDue(
  recording: RecordingTiming,
  table: { speaking: boolean; lastSpokeAt: number },
  rules: TableRules,
  now: number,
): RecordingDue {
  const past = (since: number, minutes: number) => minutes > 0 && now - since >= minutes * 60_000;
  if (past(recording.startedAt, rules.maxRecordingMinutes))
    return { action: 'stop', reason: 'too-long' };
  if (recording.paused)
    return past(recording.pausedAt, rules.stopWhenPausedMinutes)
      ? { action: 'stop', reason: 'paused-too-long' }
      : null;
  const quietSince = Math.max(recording.capturingSince, table.lastSpokeAt);
  return !table.speaking && past(quietSince, rules.pauseWhenQuietMinutes)
    ? { action: 'pause', reason: 'quiet' }
    : null;
}
