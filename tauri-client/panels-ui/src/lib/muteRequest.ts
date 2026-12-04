import type { Member } from '../types/index.js';

/** How long the DM waits for the player's app to answer before the notice says it did not. */
export const ASK_WAIT_MS = 5000;
/** How long the DM's notice stays after it is settled. */
export const ASK_SHOW_MS = 8000;

/** The DM may ask a player to mute only when that player is in voice with an open mic (and it is not themselves). */
export function canAskToMute(member: Member, selfId: string | null): boolean {
  return member.role === 'player' && member.userId !== selfId && member.inVoice && !member.muted;
}

/** What the player's notice says. The event carries no name, so it comes from the table's DM. */
export function muteRequestText(dmName: string | undefined): string {
  return dmName ? `${dmName} (the DM) asked you to mute` : 'The DM asked you to mute';
}

export type AskResult = 'waiting' | 'landed' | 'unconfirmed';

/** The player's own audio state is the only answer there is: it flips to muted, or it does not. */
export function askResult(muted: boolean, waitedMs: number): AskResult {
  if (muted) return 'landed';
  return waitedMs >= ASK_WAIT_MS ? 'unconfirmed' : 'waiting';
}

/** The DM's line for each result. */
export function askText(name: string, result: AskResult): string {
  switch (result) {
    case 'waiting':
      return `Asked ${name} to mute…`;
    case 'landed':
      return `${name} is muted`;
    case 'unconfirmed':
      return `${name}'s app did not confirm`;
  }
}
