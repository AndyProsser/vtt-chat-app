import type { MapColours } from './mapDraw.js';

/** How much of the ink is in muted text; the rest is the background. */
const MUTED_INK = 0.75;

const HEX = /^#[0-9a-f]{6}$/i;

function mix(a: string, b: string, share: number): string {
  if (!HEX.test(a) || !HEX.test(b)) return a;
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mixed = [0, 1, 2].map((i) =>
    Math.round(channel(a, i) * share + channel(b, i) * (1 - share))
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${mixed.join('')}`;
}

/** The canvas's colours from the active theme. `read` gives a CSS variable's value, `''` when it has none. */
export function mapColours(read: (name: string) => string): MapColours {
  const or = (name: string, fallback: string) => read(name).trim() || fallback;
  const text = or('--vtt-ink', '#222222');
  const surface = or('--vtt-bg', '#ffffff');
  return { text, surface, muted: mix(text, surface, MUTED_INK), line: or('--vtt-edge', '#bbbbbb') };
}
