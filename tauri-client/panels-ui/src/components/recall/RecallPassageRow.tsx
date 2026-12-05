import type { RecallContext, RecallPassage } from '@vtt-chat-app/shared';

import { RecallSnippet } from './RecallSnippet.js';

/** One moment found: where it came from, the matched words, and when opened, the text around it. */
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
  return (
    <div className="vtt-recall-passage">
      <button type="button" className="vtt-hit" aria-expanded={open} onClick={onToggle}>
        <b>{passage.label}</b>
        <RecallSnippet snippet={passage.snippet} />
      </button>
      {open && context && (
        <div className="vtt-recall-context">
          {context.before.map((t, i) => (
            <p key={`b${i}`} className="vtt-muted">
              {t}
            </p>
          ))}
          <p>
            <RecallSnippet snippet={context.passage.snippet} />
          </p>
          {context.after.map((t, i) => (
            <p key={`a${i}`} className="vtt-muted">
              {t}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
