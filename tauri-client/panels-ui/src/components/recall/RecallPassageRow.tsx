import type { RecallContext, RecallPassage } from '@vtt-chat-app/shared';
import { ExternalLink } from 'lucide-react';

import { snippetParts } from '../../lib/history.js';
import { recallTarget } from '../../lib/recallTarget.js';
import { MarkdownSnippet } from '../MarkdownSnippet.js';
import { MarkdownView } from '../MarkdownView.js';

/**
 * One moment found: where it came from and its text as Markdown, the matched words marked. Opened, the whole passage
 * with a little of what came before and after, every place the words appear marked.
 */
export function RecallPassageRow({
  passage,
  open,
  context,
  onToggle,
}: {
  passage: RecallPassage;
  open: boolean;
  context: RecallContext | null;
  onToggle: () => void;
}) {
  const words = snippetParts(passage.snippet)
    .filter((p) => p.mark)
    .map((p) => p.text);
  const target = recallTarget(passage);
  // A PDF's text runs across its columns, so its neighbours add noise: a handout shows the passage and the way in.
  const around = passage.source !== 'handout';
  return (
    <div className="vtt-recall-passage">
      <button type="button" className="vtt-hit" aria-expanded={open} onClick={onToggle}>
        <span className="vtt-recall-label">{passage.label}</span>
        <MarkdownSnippet snippet={passage.snippet} rich everywhere />
      </button>
      {target && (
        <button
          type="button"
          className="vtt-recall-open"
          onClick={() => void target.open().catch(() => undefined)}
        >
          <ExternalLink size={12} aria-hidden /> {target.label}
        </button>
      )}
      {open && context && (
        <div className="vtt-recall-context">
          {around &&
            context.before.map((t, i) => (
              <div key={`b${i}`} className="vtt-muted">
                <MarkdownView text={t} rich />
              </div>
            ))}
          <MarkdownSnippet snippet={context.passage.snippet} rich everywhere extra={words} />
          {around &&
            context.after.map((t, i) => (
              <div key={`a${i}`} className="vtt-muted">
                <MarkdownView text={t} rich />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
