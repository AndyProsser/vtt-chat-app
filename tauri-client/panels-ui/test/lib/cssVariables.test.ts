import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { themeCss } from '../../src/lib/themes.js';

const css = (name: string) =>
  readFileSync(join(import.meta.dirname, '../../src/styles', name), 'utf8');
const sheets = ['main.css', 'theme.css', 'tokens.css'].map(css).join('\n');
// The font variables come from the shared kit.
const kit = readFileSync(
  join(import.meta.dirname, '../../../../ui-kit/src/styles/tokens.css'),
  'utf8',
);
// Set from code while running (PanelPopover.tsx).
const RUNTIME = ['--vtt-pop-top'];
const defined = new Set([
  ...RUNTIME,
  ...[...`${themeCss()}\n${kit}\n${sheets}`.matchAll(/(--vtt-[\w-]+)\s*:/g)].map((m) => m[1]!),
]);

describe('the stylesheets', () => {
  // An undefined variable does not fail loudly: the border, fill or colour just falls back.
  it('use only theme variables that exist', () => {
    const used = [...sheets.matchAll(/var\(\s*(--vtt-[\w-]+)/g)].map((m) => m[1]!);
    expect([...new Set(used)].filter((name) => !defined.has(name))).toEqual([]);
  });
});
