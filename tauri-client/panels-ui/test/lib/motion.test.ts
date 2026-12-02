import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/main.css', 'utf8');
const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));

describe('panel motion', () => {
  it('slides the sound drawer and the drop-down screens down, and fades pop-out windows in', () => {
    expect(css).toMatch(/@keyframes vtt-slide-down\s*\{/);
    expect(css).toMatch(/@keyframes vtt-fade-in\s*\{/);
    expect(css).toMatch(/\.vtt-drawer\s*\{[^}]*animation:\s*vtt-slide-down/);
    expect(css).toMatch(/\.vtt-panel-pop\s*\{[^}]*animation:\s*vtt-slide-down/);
    expect(css).toMatch(/html\.vtt-popout #root\s*\{[^}]*animation:\s*vtt-fade-in/);
  });

  it('keeps the movement short (a quarter of a second at most) so it feels smooth, not slow', () => {
    for (const m of css.matchAll(/animation:\s*vtt-(?:slide-down|fade-in)\s+(\d+)ms/g)) {
      expect(Number(m[1])).toBeLessThanOrEqual(250);
    }
  });

  it('switches all of it off for people who ask for less motion', () => {
    expect(reduced).toContain('.vtt-drawer');
    expect(reduced).toContain('.vtt-panel-pop');
    expect(reduced).toContain('html.vtt-popout #root');
    expect(reduced).toMatch(/animation:\s*none/);
  });
});
