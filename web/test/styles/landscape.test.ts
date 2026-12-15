import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/styles/phone.css', import.meta.url), 'utf8');
const QUERY = '@media (orientation: landscape) and (max-height: 500px)';

describe('a phone on its side (0.8.5)', () => {
  const block = css.slice(css.indexOf(QUERY));

  it('has its own rules, last in the file so they win over the wide-screen card', () => {
    expect(css).toContain(QUERY);
    expect(css.indexOf(QUERY)).toBeGreaterThan(css.lastIndexOf('@media (min-width'));
  });

  it.each(['.phone-shell', '.phone-header', '.phone-tab', '.phone-composer', '.phone-rail'])(
    'tightens %s',
    (selector) => {
      expect(block).toContain(selector);
    },
  );

  it('lets the table name take the free space, so Get the app and the menu sit at the right-hand end', () => {
    expect(block).toMatch(/\.phone-header > \.phone-header-table \{[^}]*flex: 1/);
    expect(block).toMatch(/\.phone-header-actions \{[^}]*margin-left: auto/);
  });

  it('gives the app the whole screen, clear of the notch', () => {
    expect(block).toContain('max-width: none');
    expect(block).toContain('env(safe-area-inset-left)');
  });
});
