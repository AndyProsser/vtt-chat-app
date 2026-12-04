import { describe, expect, it } from 'vitest';

import { isMine, lineName, lineText } from '../../../src/lib/phone/lineStyle.js';

describe('a character’s line on the phone', () => {
  it('is named for the character, to the DM (who sent it) as to a player', () => {
    expect(lineName({ fromName: 'Dee', speaker: 'Gribbit' })).toBe('Gribbit');
    expect(lineName({ fromName: 'Gribbit' })).toBe('Gribbit');
  });
  it('reads an action line as the character doing it', () => {
    expect(lineText({ kind: 'do', text: 'waves', fromName: 'Dee', speaker: 'Gribbit' })).toBe(
      'Gribbit waves',
    );
    expect(lineText({ kind: 'do', text: 'waves', fromName: 'Pat' })).toBe('Pat waves');
  });
});

describe('which side a character’s line sits on', () => {
  it('is another speaker’s side, even for the DM who sent it', () => {
    expect(isMine({ fromId: 'dm', speaker: 'Gribbit' }, 'dm')).toBe(false);
    expect(isMine({ fromId: 'dm' }, 'dm')).toBe(true);
    expect(isMine({ fromId: null, speaker: 'Gribbit' }, 'p1')).toBe(false);
  });
});
