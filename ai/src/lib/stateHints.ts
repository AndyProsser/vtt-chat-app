import { storyStateLine, type CharacterState, type StateHistory } from '@vtt-chat-app/shared';

import type { SummaryContext } from '../types/index.js';

/** The newest reading of how they look, on one line: what the player wrote, with any line breaks closed up. */
function appearanceLine(h: StateHistory): string | null {
  const look: CharacterState['appearance'] =
    (h.end ?? h.during?.at(-1) ?? h.start)?.appearance ?? {};
  const said = Object.entries(look).map(([k, v]) => `${k} ${v.replace(/\s+/g, ' ')}`);
  return said.length ? `${h.name}: ${said.join('; ')}` : null;
}

/**
 * What a tale may use about the characters it tells of: how they came out of it, in words with no numbers, and how
 * their players describe them. The exact wording (`exactStateLines`) is for the Game Master and never comes here.
 */
export function stateHints(
  histories: readonly StateHistory[],
): Pick<SummaryContext, 'condition' | 'appearance'> {
  const condition = histories.flatMap((h) => storyStateLine(h) ?? []);
  const appearance = histories.flatMap((h) => appearanceLine(h) ?? []);
  return {
    ...(condition.length ? { condition } : {}),
    ...(appearance.length ? { appearance } : {}),
  };
}
