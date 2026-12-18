import type { PortraitCharacter, PortraitStore } from './store.js';

/** A character named to the DM is left alone for this many sessions. */
const QUIET_SESSIONS = 4;

/**
 * Picks at most one character who played with too little written about them, for a line on the DM's brief. `earlier`
 * holds the campaign's earlier recording ids, newest first.
 */
export async function nudgeThin(
  portraits: PortraitStore,
  played: readonly PortraitCharacter[],
  recordingId: string,
  earlier: readonly string[],
  now: number,
): Promise<void> {
  const stories = [];
  for (const c of played) {
    const story = await portraits.getStory(c.id);
    if (story?.nudgedRecordingId === recordingId) return; // a retry
    if (story?.thin) stories.push(story);
  }
  const recent = new Set(earlier.slice(0, QUIET_SESSIONS));
  const next = stories
    .filter((s) => !s.nudgedRecordingId || !recent.has(s.nudgedRecordingId))
    .sort(
      (a, b) =>
        (a.nudgedAt ?? -1) - (b.nudgedAt ?? -1) || a.characterId.localeCompare(b.characterId),
    )[0];
  if (next) await portraits.markNudged(next.characterId, recordingId, now);
}
