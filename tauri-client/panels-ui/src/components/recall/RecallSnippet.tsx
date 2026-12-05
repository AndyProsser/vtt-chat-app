import { snippetParts } from '../../lib/history.js';

/** A Recall snippet: plain text with the matched words marked (never rendered as markup). */
export function RecallSnippet({ snippet }: { snippet: string }) {
  return (
    <span className="vtt-recall-snippet">
      {snippetParts(snippet).map((p, i) =>
        p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>,
      )}
    </span>
  );
}
