import { describe, expect, it } from 'vitest';

import { sheetLink } from '../../src/lib/sheetLink.js';

describe('the D&D Beyond sheet link', () => {
  it('accepts the public sheet address, and gives back one clean address', () => {
    const want = 'https://www.dndbeyond.com/characters/12345678';
    expect(sheetLink('https://www.dndbeyond.com/characters/12345678')).toBe(want);
    expect(sheetLink('https://dndbeyond.com/characters/12345678/')).toBe(want);
    expect(sheetLink('  https://www.dndbeyond.com/characters/12345678?x=1#top ')).toBe(want);
    expect(sheetLink('https://www.dndbeyond.com/profile/someone/characters/12345678')).toBe(want);
  });
  it('is nothing for no link, an unlinked character, or an older server', () => {
    for (const none of [undefined, null, '', '   ', 42, {}])
      expect(sheetLink(none)).toBeUndefined();
  });
  it('refuses anything that is not a D&D Beyond character page, so it is never opened', () => {
    for (const bad of [
      'http://www.dndbeyond.com/characters/1',
      'https://evil.example/characters/12345678',
      'https://www.dndbeyond.com.evil.example/characters/1',
      'https://www.dndbeyond.com/characters/abc',
      'https://www.dndbeyond.com/characters/1234567890123',
      'javascript:alert(1)',
      'https://www.dndbeyond.com@evil.example/characters/1',
      'file:///etc/passwd',
    ])
      expect(sheetLink(bad)).toBeUndefined();
  });
});
