// Sentences of a tale, for the steps that cut it (grounding, the review, the length cap), and the tidying a tale gets
// afterwards (0.8.3). The first 10x run showed a plain "ends at . ! ?" split leaving fragments behind: the closing `*` of
// an italic quote began the next "sentence" (and, at the start of a paragraph, Markdown shows `* ` as a bullet), and a
// `?` inside brackets cut a sentence in two, leaving ") or check doors" behind. The VM reprocess of the same session
// (2026-12-11) showed the same inside a quote: `"Another split? Total disaster"—but…` lost its first half and left
// `disaster"—but…` in the middle of a paragraph. So a sentence ends inside neither brackets nor an open quote.

const END = /[.!?…]/;
/** What may follow a sentence's last mark and still belong to it: closing quotes, brackets and emphasis. */
const CLOSER = /["'”’)\]*_]/;

/**
 * The text as sentences, each with the whitespace after it; a run of newlines is a piece of its own, so the pieces join
 * back to the text exactly. A sentence never ends inside brackets or an open double quote, and keeps the quote marks
 * and emphasis that close it. Quote state is per paragraph, so one unclosed quote costs at most that paragraph's cuts.
 */
export function splitSentences(text: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  let depth = 0;
  let quoted = false;
  let i = 0;
  const quote = (ch: string) => {
    if (ch === '"') quoted = !quoted;
    else if (ch === '“') quoted = true;
    else if (ch === '”') quoted = false;
  };
  const cut = (end: number) => {
    if (end > start) pieces.push(text.slice(start, end));
    start = end;
  };
  while (i < text.length) {
    const ch = text[i] as string;
    if (ch === '\n') {
      cut(i);
      let j = i;
      while (j < text.length && text[j] === '\n') j++;
      cut(j);
      depth = 0;
      quoted = false;
      i = j;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    else quote(ch);
    if (depth === 0 && END.test(ch)) {
      let j = i + 1;
      while (j < text.length && END.test(text[j] as string)) j++;
      while (j < text.length && CLOSER.test(text[j] as string)) quote(text[j++] as string);
      // Only a mark followed by a space or the end ends a sentence (not 3.5, not "e.g.x"), and not inside a quote.
      const spaced = j === text.length || text[j] === ' ' || text[j] === '\t' || text[j] === '\n';
      if (spaced && !quoted) {
        let k = j;
        while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k++;
        cut(k);
        i = k;
        continue;
      }
      i = j;
      continue;
    }
    i++;
  }
  cut(text.length);
  return pieces;
}

/**
 * Speech in plain quote marks: the bard is asked for that, and a model that still sets a quote in italics or bold
 * (`*"Like this,"*`, or `"*like this*,"`) has it taken off. Emphasis inside a quote, or outside one, stays.
 */
export function plainQuotes(text: string): string {
  return text
    .replace(/(\*{1,2}|_{1,2})(["“][^"”\n]*?["”])\1/g, '$2')
    .replace(/(["“])(\*{1,2}|_{1,2})([^*_\n"”]+?)\2([,.!?…]*["”])/g, '$1$3$4');
}

/** One paragraph with emphasis it cannot close taken away (the words stay); balanced emphasis is left alone. */
function balanceEmphasis(paragraph: string): string {
  const runs = paragraph.match(/\*+/g) ?? [];
  const singles = runs.reduce((n, r) => n + (r.length % 2), 0);
  const doubles = runs.reduce((n, r) => n + (r.length >= 2 ? 1 : 0), 0);
  if (singles % 2 === 0 && doubles % 2 === 0) return paragraph;
  return paragraph.replace(/\*+/g, (run) => {
    const keepDouble = run.length >= 2 && doubles % 2 === 0;
    const keepSingle = run.length % 2 === 1 && singles % 2 === 0;
    return (keepDouble ? '**' : '') + (keepSingle ? '*' : '');
  });
}

/**
 * A tale's Markdown after it is cut and trimmed: no stray bullet or closing bracket at the start of a paragraph (tales
 * have no lists), and no emphasis left open. A heading and a blockquote are left as they are.
 */
export function tidyTaleMarkdown(text: string): string {
  return text
    .split(/(\n+)/)
    .map((part) => {
      if (part.startsWith('\n') || part.startsWith('#') || part.startsWith('>')) return part;
      const unled = part.replace(/^(?:[*+-][ \t]+|[)\]]+[ \t]*)/, '');
      return balanceEmphasis(unled);
    })
    .join('');
}
