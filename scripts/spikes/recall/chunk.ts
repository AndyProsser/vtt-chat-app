// Recall spike: cut text into ~200-word passages (design: "Indexing"). Throwaway.

export interface Line {
  speaker: string;
  startMs: number;
  text: string;
}

const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** Merged dialogue windows of about `targetWords`, cut on an utterance boundary; each window after the first starts
 *  with the last utterance of the one before (one utterance of overlap). */
export function chunkTranscript(
  lines: Line[],
  targetWords = 200,
): { startMs: number; text: string }[] {
  const sorted = [...lines]
    .filter((l) => l.text.trim() !== '')
    .sort((a, b) => a.startMs - b.startMs);
  const out: { startMs: number; text: string }[] = [];
  let window: Line[] = [];
  let words = 0;
  for (const line of sorted) {
    window.push(line);
    words += wordCount(line.text);
    if (words >= targetWords) {
      out.push(render(window));
      const last = window[window.length - 1];
      window = [last];
      words = wordCount(last.text);
    }
  }
  if (window.length > 0 && (out.length === 0 || window.length > 1)) out.push(render(window));
  return out;
}

function render(window: Line[]): { startMs: number; text: string } {
  return {
    startMs: window[0].startMs,
    text: window.map((l) => `${l.speaker}: ${l.text.trim()}`).join('\n'),
  };
}

/** One chunk per `##`/`###` section; a section over 300 words is split at paragraph boundaries. */
export function chunkMarkdown(md: string, maxWords = 300): { heading: string; text: string }[] {
  const out: { heading: string; text: string }[] = [];
  let heading = '';
  let body: string[] = [];
  const flush = (): void => {
    const paras = body
      .join('\n')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    let cur: string[] = [];
    let words = 0;
    for (const p of paras) {
      if (words > 0 && words + wordCount(p) > maxWords) {
        out.push({ heading, text: cur.join('\n\n') });
        cur = [];
        words = 0;
      }
      cur.push(p);
      words += wordCount(p);
    }
    if (cur.length > 0) out.push({ heading, text: cur.join('\n\n') });
    body = [];
  };
  for (const line of md.split('\n')) {
    const m = /^#{1,3}\s+(.*)$/.exec(line);
    if (m) {
      flush();
      heading = m[1].trim();
    } else body.push(line);
  }
  flush();
  return out;
}
