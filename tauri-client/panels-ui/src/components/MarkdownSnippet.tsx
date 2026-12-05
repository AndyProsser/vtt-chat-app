import { useEffect, useRef } from 'react';

import { snippetMarkdown } from '../lib/history.js';
import { markAll, markFirst } from '../lib/highlight.js';
import { MarkdownView } from './MarkdownView.js';

/**
 * A search hit's text as Markdown (cut cleanly, so no stray `**`), with the words that matched marked. History marks
 * each word's first appearance; Recall (`everywhere`) marks them all. `extra` adds words to mark that the snippet does
 * not carry (an opened Recall passage, read in full).
 */
export function MarkdownSnippet({
  snippet,
  rich = false,
  everywhere = false,
  extra = [],
}: {
  snippet: string;
  rich?: boolean;
  everywhere?: boolean;
  extra?: readonly string[];
}) {
  const { text, marks } = snippetMarkdown(snippet);
  const words = [...marks, ...extra];
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const seen = new Set<string>();
    for (const m of words) {
      if (seen.has(m.toLowerCase()) || !root.current) continue;
      seen.add(m.toLowerCase());
      (everywhere ? markAll : markFirst)(root.current, m);
    }
  }, [text, words.join('\u0000')]);
  return (
    <span ref={root} className="vtt-snippet">
      {/* Keyed by its text: the marks are added to the DOM directly, so new text starts from fresh nodes. */}
      <MarkdownView key={text} text={text} rich={rich} />
    </span>
  );
}
