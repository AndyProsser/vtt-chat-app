import { describe, expect, it } from 'vitest';

import { isMobile } from '../../src/lib/device.js';

describe('isMobile', () => {
  it('is true for a phone and for an iPad that asks for the desktop site', () => {
    expect(isMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148')).toBe(
      true,
    );
    expect(isMobile('Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36')).toBe(true);
    expect(isMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
  });
  it('is false for a computer', () => {
    expect(isMobile('Mozilla/5.0 (X11; Linux x86_64) Chrome/130')).toBe(false);
    expect(isMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
  });
});
