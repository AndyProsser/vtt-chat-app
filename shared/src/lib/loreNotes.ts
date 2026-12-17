import type { LoreSection } from '../consts/lore.js';

const FENCE = /^\s{0,3}(```|~~~)/;
const HEADING = /^(#{1,2})(\s|$)/;

/** Which lines are headings of level 1 or 2, leaving out anything inside a fenced code block. */
function headingLines(lines: string[]): boolean[] {
  let fence: string | null = null;
  return lines.map((line) => {
    const mark = FENCE.exec(line)?.[1];
    if (mark) {
      if (fence === null) fence = mark;
      else if (fence === mark) fence = null;
      return false;
    }
    return fence === null && HEADING.test(line);
  });
}

function bounds(lines: string[], section: LoreSection): { start: number; end: number } | null {
  const headings = headingLines(lines);
  const start = lines.findIndex((l, i) => headings[i] && l.trimEnd() === `## ${section}`);
  if (start === -1) return null;
  const next = headings.findIndex((h, i) => h && i > start);
  return { start, end: next === -1 ? lines.length : next };
}

/** The lines a section takes: `start` is its heading, `end` the next heading (or the end); null when it has none. */
export function sectionBounds(
  body: string,
  section: LoreSection,
): { start: number; end: number } | null {
  return bounds(body.split('\n'), section);
}

/** The text under `## <section>` up to the next `#` or `##` heading, trimmed; null when the heading is absent. */
export function readSection(body: string, section: LoreSection): string | null {
  const lines = body.split('\n');
  const at = bounds(lines, section);
  return (
    at &&
    lines
      .slice(at.start + 1, at.end)
      .join('\n')
      .trim()
  );
}

/** Makes `text` safe to put under a `##` heading: no headings of its own at that level, no code fence left open. */
function contained(text: string): string {
  let fence: string | null = null;
  const lines = text
    .trim()
    .split('\n')
    .map((line) => {
      const mark = FENCE.exec(line)?.[1];
      if (mark) {
        if (fence === null) fence = mark;
        else if (fence === mark) fence = null;
        return line;
      }
      return fence === null ? line.replace(HEADING, '###$2') : line;
    });
  if (fence !== null) lines.push(fence);
  return lines.join('\n');
}

/** `body` with that section's text replaced, or the section added at the end. Nothing outside it changes. */
export function writeSection(body: string, section: LoreSection, text: string): string {
  const block = [`## ${section}`, contained(text)].join('\n');
  const lines = body.split('\n');
  const at = bounds(lines, section);
  if (!at) {
    const before = body.trimEnd();
    return before === '' ? block : `${before}\n\n${block}`;
  }
  const after = lines.slice(at.end);
  return [...lines.slice(0, at.start), block, ...(after.length > 0 ? ['', ...after] : [])].join(
    '\n',
  );
}
