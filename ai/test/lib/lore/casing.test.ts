import { describe, expect, it } from 'vitest';

import { inSourceCase, titled } from '../../../src/lib/lore/casing.js';

describe('a name in the case the source writes it', () => {
  it('takes the capitals the source gives a proper name', () => {
    expect(inSourceCase("hel's coin", "| Vault altar | *Hel's Coin* | Common |")).toBe(
      "Hel's Coin",
    );
  });

  it('prefers the spelling with the most capitals when the source varies', () => {
    const text =
      'A Potion of Fire Resistance sits in the nest.\nThe elder gives 1 potion of fire resistance each.';
    expect(inSourceCase('potion of fire resistance', text)).toBe('Potion of Fire Resistance');
  });

  it('leaves a common noun alone when a sentence merely starts with it', () => {
    const text = 'Fire snake hisses at the party.\nThe party meets a fire snake in the lava.';
    expect(inSourceCase('fire snake', text)).toBe('fire snake');
  });

  it('does not take a capital that is only there because a line or sentence starts', () => {
    expect(inSourceCase('fire snake', 'It rests. Fire snake bites.\n- Fire snake flees.')).toBe(
      'fire snake',
    );
  });

  it('finds the name across line breaks and extra spaces', () => {
    expect(inSourceCase('gem of brightness', 'They find a Gem  of\nBrightness here.')).toBe(
      'Gem of Brightness',
    );
  });

  it('only adds capitals, never takes them away from a name the model already capitalised', () => {
    expect(inSourceCase('The Salt Choir', 'the Salt Choir sings; Maps are sold')).toBe(
      'The Salt Choir',
    );
    expect(inSourceCase('Maps', 'a trader sells maps')).toBe('Maps');
  });

  it('keeps the name as given when the source does not have it', () => {
    expect(inSourceCase('Wand of Binding', 'An empty room.')).toBe('Wand of Binding');
  });

  it('is not thrown by characters that mean something in a pattern', () => {
    expect(inSourceCase('scroll (fire)', 'a Scroll (Fire) of heat')).toBe('Scroll (Fire)');
  });
});

describe('a name as a heading', () => {
  it('capitalises each word but the small ones in the middle', () => {
    expect(titled('securing the Cinder Crown')).toBe('Securing the Cinder Crown');
    expect(titled("the crown's song")).toBe("The Crown's Song");
    expect(titled('fire snake')).toBe('Fire Snake');
    expect(titled('gem of brightness or fire opals')).toBe('Gem of Brightness or Fire Opals');
  });

  it('keeps capitals the name already has', () => {
    expect(titled("Hel's Coin")).toBe("Hel's Coin");
    expect(titled('DM brief')).toBe('DM Brief');
  });

  it('turns a shouted heading into a name, and leaves short abbreviations alone', () => {
    expect(titled('CINDER GALLERY')).toBe('Cinder Gallery');
    expect(titled('COUNTDOWN')).toBe('Countdown');
    expect(titled("THE MOUNTAIN'S PATIENCE")).toBe("The Mountain's Patience");
    expect(titled('THE EMBER VAULT')).toBe('The Ember Vault');
    expect(titled('SRD cross-reference')).toBe('SRD Cross-reference');
  });
});
