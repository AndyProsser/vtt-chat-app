import { createHash } from 'node:crypto';

import { pickSpotlight, visibleLines } from './rules.js';
import type { PortraitCharacter, PortraitStore } from './store.js';

/** `"Name: line"` for the tales of one recording: everyone's own, and the few the session's tale is offered. */
export interface TaleLines {
  own: Map<string, string[]>;
  session: string[];
}

/** A steady choice among a character's lines, so different sessions bring up different ones. */
const nth = (recordingId: string, characterId: string, of: number): number =>
  createHash('sha256').update(`${recordingId}:${characterId}`).digest().readUInt32BE(0) % of;

/**
 * Reads the portraits of those who played and settles whose turn it is in the session's tale. The turn is written down
 * first, so a retry of the same recording picks the same two.
 */
export async function taleLines(
  portraits: PortraitStore,
  played: readonly PortraitCharacter[],
  recordingId: string,
  now: number,
): Promise<TaleLines> {
  const own = new Map<string, string[]>();
  const turns: { characterId: string; featuredAt: number | null; here: boolean }[] = [];
  for (const c of played) {
    const lines = visibleLines(await portraits.lines(c.id)).map((l) => `${c.name}: ${l.text}`);
    if (lines.length === 0) continue;
    own.set(c.id, lines);
    const story = await portraits.getStory(c.id);
    turns.push({
      characterId: c.id,
      featuredAt: story?.featuredAt ?? null,
      here: story?.featuredRecordingId === recordingId,
    });
  }
  const before = turns.filter((t) => t.here);
  const chosen = before.length ? before : pickSpotlight(turns);
  const session: string[] = [];
  for (const { characterId } of chosen) {
    if (!before.length) await portraits.markFeatured(characterId, recordingId, now);
    const lines = own.get(characterId)!;
    session.push(lines[nth(recordingId, characterId, lines.length)]!);
  }
  return { own, session };
}
