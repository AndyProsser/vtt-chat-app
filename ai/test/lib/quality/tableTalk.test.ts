import { describe, expect, it } from 'vitest';

import { stripTableTalk } from '../../../src/lib/quality/tableTalk.js';

describe('stripTableTalk (0.8.4)', () => {
  it('cuts the phone call that reached the tales on the 2026-12-11 reprocess', () => {
    const tale =
      'Wes crept to the ledger. A phone rang somewhere, and the table carried on. Dani lit the tallow.';
    const out = stripTableTalk(tale);
    expect(out.text).toBe('Wes crept to the ledger. Dani lit the tallow.');
    expect(out.removed).toEqual(['A phone rang somewhere, and the table carried on.']);
  });

  it('cuts the Game Master, by role and by name, and the players', () => {
    const tale =
      'The blade was a gift from the Game Master. Hollis smiled at the table. The players cheered. Wes kept the blade.';
    const out = stripTableTalk(tale, { gameMaster: 'Hollis' });
    expect(out.text).toBe('Wes kept the blade.');
    expect(out.removed).toHaveLength(3);
  });

  it('leaves dice and rules alone: a sentence about a roll is usually a real event', () => {
    const tale = 'Wes rolled a natural 20 and the door gave way. Dani failed her saving throw.';
    expect(stripTableTalk(tale).text).toBe(tale);
  });

  it('keeps words the campaign world itself uses (a modern or sci-fi game)', () => {
    const tale = 'The detective answered the telephone. A voice whispered the address.';
    expect(
      stripTableTalk(tale, { world: ['The Ritz Hotel: has a telephone in the lobby.'] }).text,
    ).toBe(tale);
    expect(stripTableTalk(tale).text).toBe('A voice whispered the address.');
  });

  it("keeps an NPC who shares the Game Master's name when memory knows them", () => {
    const tale = 'Hollis the ferryman took their coin.';
    expect(stripTableTalk(tale, { gameMaster: 'Hollis', world: ['Hollis: a ferryman'] }).text).toBe(
      tale,
    );
  });

  it('never cuts the title, and gives the tale back whole rather than leave nothing', () => {
    const tale = '# The Ringing Phone\n\nSomeone texted the DM.';
    expect(stripTableTalk(tale).text).toBe(tale);
    const titled = '# The Ledger\n\nA phone rang. Wes ran.';
    expect(stripTableTalk(titled).text).toBe('# The Ledger\n\nWes ran.');
  });

  it('does not match inside other words (Dmitri, Agmund, xylophonist)', () => {
    const tale = 'Dmitri and Agmund sailed. The xylophonist played.';
    expect(stripTableTalk(tale).text).toBe(tale);
  });
});
