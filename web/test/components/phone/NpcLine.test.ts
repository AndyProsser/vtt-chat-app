import { describe, expect, it } from 'vitest';

import { lineName, lineText } from '../../../src/lib/phone/lineStyle.js';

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
