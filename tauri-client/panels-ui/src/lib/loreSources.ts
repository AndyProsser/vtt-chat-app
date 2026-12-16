import type { LoreOverview, LoreSourceStatus } from '@vtt-chat-app/shared';

export const SOURCE_STATUS_LABEL: Record<LoreSourceStatus, string> = {
  ready: 'Ready',
  reading: 'Reading…',
  'no-text': 'No text found',
  failed: 'Could not be read',
};

export function buildRunning(overview: LoreOverview): boolean {
  return overview.build?.status === 'queued' || overview.build?.status === 'running';
}

/** Something a build would read: a ready source no build has read as it is now, or a suggestion to work out again. */
export function canBuild(overview: LoreOverview): boolean {
  return (
    overview.sources.some((s) => s.status === 'ready' && !s.built) ||
    (overview.waiting > 0 && overview.sources.some((s) => s.status === 'ready'))
  );
}
