import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { mapColours } from '../../src/lib/mapColours.js';
import { themeCss } from '../../src/lib/themes.js';

const css = (name: string) =>
  readFileSync(join(import.meta.dirname, '../../src/styles', name), 'utf8');
const main = css('main.css');
const shape = css('tokens.css') + css('theme.css');
const defined = new Set(
  [...`${themeCss()}\n${main}\n${shape}`.matchAll(/(--vtt-[\w-]+)\s*:/g)].map((m) => m[1]),
);

describe('the map’s colours', () => {
  it('uses only theme variables that exist', () => {
    const read: string[] = [];
    mapColours((name) => (read.push(name), ''));
    const styles = main.slice(main.indexOf('/* The memory map window'));
    const used = [...read, ...[...styles.matchAll(/var\((--vtt-[\w-]+)/g)].map((m) => m[1]!)];
    expect(used.filter((name) => !defined.has(name))).toEqual([]);
  });

  it('makes muted text from the theme’s ink and background', () => {
    const theme: Record<string, string> = { '--vtt-ink': '#000000', '--vtt-bg': '#ffffff' };
    const colours = mapColours((name) => theme[name] ?? '');
    expect(colours.muted).toBe('#404040');
    expect(colours.surface).toBe('#ffffff');
  });
});
