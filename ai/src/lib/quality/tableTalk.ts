// Table talk kept out of a tale (0.8.4). The bard is asked to tell only the story, but a note like "Someone's phone
// rang and the table carried on" still came through as part of the story (the 2026-12-11 reprocess: chapter 1, the
// session tale and two character tales). So after the bard, any sentence that plainly belongs to the real world is cut,
// the way an ungrounded name is (grounding.ts). Scribe's notes and the Game Master's brief are left alone: the DM may
// want to know the table stopped for a call.

import { TABLE_TALK_PATTERNS } from '../../consts/tableTalk.js';
import { splitSentences } from './sentences.js';

export interface TableTalkOptions {
  /** The Game Master's display name: never a character in the tale, so a sentence naming them is table talk. */
  gameMaster?: string;
  /**
   * What the campaign's own world is made of (its memory lines, the Game Master's notes). A table-talk word or the
   * Game Master's name that appears here belongs to the fiction (a sci-fi game's computers, an NPC who shares the
   * DM's name), so it is never cut.
   */
  world?: readonly string[];
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The patterns that mark table talk for this campaign: the shared list, less what its world uses, plus the GM's name. */
function patternsFor(options: TableTalkOptions): RegExp[] {
  const world = (options.world ?? []).join('\n');
  const inWorld = (p: RegExp) => world !== '' && p.test(world);
  const patterns = TABLE_TALK_PATTERNS.filter((p) => !inWorld(p));
  const gm = options.gameMaster?.trim();
  if (gm) {
    const name = new RegExp(`\\b${escape(gm)}\\b`, 'i');
    if (!inWorld(name)) patterns.push(name);
  }
  return patterns;
}

/**
 * The tale without its table-talk sentences, and what was cut. A heading (the session's title) is never cut. If
 * cutting would leave no tale at all, the tale is given back as it was: a tale with a stray phone in it is better
 * than none.
 */
export function stripTableTalk(
  tale: string,
  options: TableTalkOptions = {},
): { text: string; removed: string[] } {
  const patterns = patternsFor(options);
  const removed: string[] = [];
  const kept = splitSentences(tale).filter((piece) => {
    if (piece.trim() === '' || piece.trimStart().startsWith('#')) return true;
    if (!patterns.some((p) => p.test(piece))) return true;
    removed.push(piece.trim());
    return false;
  });
  if (removed.length === 0) return { text: tale, removed };
  const text = kept
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const story = text
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('#'))
    .join(' ')
    .trim();
  return story === '' ? { text: tale, removed: [] } : { text, removed };
}
