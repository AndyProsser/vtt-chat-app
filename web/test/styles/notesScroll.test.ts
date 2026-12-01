import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/styles/phone.css', import.meta.url), 'utf8');

describe('the Notes bar', () => {
  it('leaves room above a heading it scrolls to, so the sticky bar does not cover it', () => {
    expect(css).toMatch(
      /\.phone-subscreen\s+:is\(h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\)\s*\{[^}]*scroll-margin-top/,
    );
  });
});
