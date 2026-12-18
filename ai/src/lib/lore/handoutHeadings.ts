/**
 * Handouts a DM has laid out under their own headings ("### HANDOUT 1 — THE JOB"). The model is asked to find
 * handouts too, but a small one finds them in the piece that lists them and misses the piece that holds the text, so
 * a heading that plainly says "handout" is read here, with no model: the handout is what is written under it, up to
 * the next heading or rule.
 */
const HEADING = /^ {0,3}#{1,6}[ \t]+(.*)$/;
/** No heading or rule is this long; a longer line is prose, and is not run through the patterns. */
const MAX_LINE = 500;
const RULE = /^ {0,3}([-*_])([ \t]*\1){2,}[ \t]*$/;
const HANDOUT_HEADING =
  /^(?:(?:party|individual|player)\s+)?handouts?\s+[\dA-Za-z]{1,2}\s*[—–:-]+\s*(\S.*)$/i;
const LABEL = /^\s*(?:>\s*)?\*\*(title|type)\s*:?\*\*:?\s*(.*)$/i;

export interface HeadingHandout {
  title: string;
  body: string;
  /** Where in the text the body starts, so the headings above it can be read. */
  start: number;
}

export function headingHandouts(text: string): HeadingHandout[] {
  const lines = text.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const line of lines) {
    starts.push(at);
    at += line.length + 1;
  }
  const found: HeadingHandout[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const heading = lines[i]!.length <= MAX_LINE ? HEADING.exec(lines[i]!) : null;
    // Closing hashes ("## Title ##") are trimmed here, not in the pattern, so no quantifiers overlap.
    const label = heading?.[1]!.replace(/[ \t]+#+[ \t]*$/, '').trim();
    const named = label ? HANDOUT_HEADING.exec(label.replace(/[*_]/g, '')) : null;
    if (!named) continue;
    let title = named[1]!.trim();
    const kept: string[] = [];
    let j = i + 1;
    for (
      ;
      j < lines.length &&
      (lines[j]!.length > MAX_LINE || (!HEADING.test(lines[j]!) && !RULE.test(lines[j]!)));
      j += 1
    ) {
      const label = LABEL.exec(lines[j]!);
      if (!label) kept.push(lines[j]!);
      else if (label[1]!.toLowerCase() === 'title' && label[2]!.trim()) title = label[2]!.trim();
    }
    const body = kept.join('\n').trim();
    if (body) found.push({ title: title.slice(0, 200), body, start: starts[i + 1] ?? text.length });
    i = j - 1;
  }
  return found;
}
