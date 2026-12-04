import { describe, expect, it } from 'vitest';

import {
  ASK_WAIT_MS,
  askResult,
  askText,
  canAskToMute,
  muteRequestText,
} from '../../src/lib/muteRequest.js';
import type { Member } from '../../src/types/index.js';

const player = (over: Partial<Member> = {}): Member =>
  ({ userId: 'p', role: 'player', inVoice: true, muted: false, online: true, ...over }) as Member;

describe('muteRequest', () => {
  it('offers the ask only for another player who is in voice with an open mic', () => {
    expect(canAskToMute(player(), 'dm')).toBe(true);
    expect(canAskToMute(player({ muted: true }), 'dm')).toBe(false);
    expect(canAskToMute(player({ inVoice: false }), 'dm')).toBe(false);
    expect(canAskToMute(player({ role: 'dm' }), 'p2')).toBe(false);
    expect(canAskToMute(player(), 'p')).toBe(false);
  });
  it('names the DM, and says "The DM" when the name is unknown', () => {
    expect(muteRequestText('Dee')).toBe('Dee (the DM) asked you to mute');
    expect(muteRequestText(undefined)).toBe('The DM asked you to mute');
  });
  it('says landed when they are muted, waits for the app, and then says it did not confirm', () => {
    expect(askResult(true, 0)).toBe('landed');
    expect(askResult(false, ASK_WAIT_MS - 1)).toBe('waiting');
    expect(askResult(false, ASK_WAIT_MS)).toBe('unconfirmed');
    expect(askText('Pat', 'landed')).toBe('Pat is muted');
    expect(askText('Pat', 'unconfirmed')).toBe("Pat's app did not confirm");
  });
});
