import { describe, expect, it } from 'vitest';

import { chooseFavourites, emptyPrefs, readPrefs } from '../../src/lib/soundPrefs.js';

const fallback = ['a', 'b'];

describe('chooseFavourites', () => {
  it('uses what the server holds once it is the source of truth', () => {
    const server = { ...emptyPrefs(), favourites: ['x', 'y'] };
    expect(chooseFavourites({ server, synced: false, local: ['l'], fallback })).toEqual({
      pins: ['x', 'y'],
      upload: false,
    });
  });

  it('trusts an empty server list when this account has synced before', () => {
    expect(
      chooseFavourites({ server: emptyPrefs(), synced: true, local: ['l'], fallback }),
    ).toEqual({ pins: [], upload: false });
  });

  it('on first sight with nothing on the server, brings this machine’s old pins up', () => {
    expect(
      chooseFavourites({ server: emptyPrefs(), synced: false, local: ['l1', 'l2'], fallback }),
    ).toEqual({ pins: ['l1', 'l2'], upload: true });
  });

  it('with no old pins either, shows the default pins without saving them', () => {
    expect(
      chooseFavourites({ server: emptyPrefs(), synced: false, local: undefined, fallback }),
    ).toEqual({ pins: fallback, upload: false });
  });

  it('waits for the server before deciding anything', () => {
    expect(chooseFavourites({ server: undefined, synced: false, local: ['l'], fallback })).toEqual({
      pins: ['l'],
      upload: false,
    });
    expect(
      chooseFavourites({ server: undefined, synced: false, local: undefined, fallback }),
    ).toEqual({ pins: fallback, upload: false });
  });
});

describe('readPrefs', () => {
  it('reads the server’s shape and fills the slots it left out', () => {
    expect(readPrefs({ favourites: ['a'], hotSlots: { '2': 'b' } })).toEqual({
      favourites: ['a'],
      hotSlots: { '1': null, '2': 'b', '3': null, '4': null, '5': null },
    });
  });
  it('refuses anything else, so a bad reply is not taken for "no favourites"', () => {
    for (const bad of [undefined, null, 'x', {}, { favourites: 'a' }, { favourites: [1] }]) {
      expect(readPrefs(bad)).toBeUndefined();
    }
  });
});
