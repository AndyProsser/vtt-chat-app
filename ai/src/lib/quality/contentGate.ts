/**
 * The content gate (the 0.8.3 design, layer 1): a stretch of transcript too thin to hold anything is never put to a model
 * on its own. Asked to describe a single line, a model describes something else (the temple, the goblin, "Elara": the
 * first stress run, 2026-12-10). Pure.
 */

import { THIN_CHUNK_MS, THIN_CHUNK_WORDS } from '../../consts/index.js';
import type { Utterance } from '../../types/index.js';

/** What the notes say of a stretch with nothing in it: written by code, never by a model. */
export const NOTHING_OF_NOTE = 'Nothing of note.';

const words = (text: string): number => text.split(/\s+/).filter((w) => w !== '').length;

/** How many words were said or typed in these lines. */
export const spokenWords = (utterances: readonly Utterance[]): number =>
  utterances.reduce((n, u) => n + words(u.text), 0);

/** Too little said, and for too little time, to ask a model about. */
export function isThin(utterances: readonly Utterance[]): boolean {
  const ms = utterances.reduce((n, u) => n + (u.typed ? 0 : Math.max(0, u.endMs - u.startMs)), 0);
  return spokenWords(utterances) < THIN_CHUNK_WORDS && ms < THIN_CHUNK_MS;
}
