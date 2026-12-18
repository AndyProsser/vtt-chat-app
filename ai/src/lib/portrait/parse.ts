export interface PortraitAnswer {
  lines: string[];
  hooks: string[];
  /** Null when the model did not say. */
  thin: boolean | null;
  /** Candidate numbers the notes showed again. */
  seen: string[];
}

const MARKED = /^\s*(?:[-*•]\s*)?\**(LINE|HOOK|THIN|SEEN)\**\s*:\**\s*(.+)$/i;

/** Reads the marked lines of an answer and nothing else: prose around them, or instead of them, is ignored. */
export function parsePortraitAnswer(answer: string): PortraitAnswer {
  const out: PortraitAnswer = { lines: [], hooks: [], thin: null, seen: [] };
  for (const raw of answer.split('\n')) {
    const match = MARKED.exec(raw);
    if (!match) continue;
    const marker = match[1]!.toUpperCase();
    const value = match[2]!
      .trim()
      .replace(/^["“]+|["”*]+$/g, '')
      .trim();
    if (!value) continue;
    if (marker === 'LINE') out.lines.push(value);
    else if (marker === 'HOOK') out.hooks.push(value);
    else if (marker === 'THIN') out.thin = /^y/i.test(value);
    else out.seen.push(...(value.match(/\d+/g) ?? []));
  }
  return out;
}
