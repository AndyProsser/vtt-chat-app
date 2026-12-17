import { Button } from '@radix-ui/themes';
import { noteView, type LoreAnswer, type LoreReviewItem } from '@vtt-chat-app/shared';
import { useState } from 'react';

import { NotesMarkdown } from '../notes/NotesMarkdown.js';

/** An unchanged stretch longer than this folds away. */
const FOLD_OVER = 3;

function Same({ text, lines }: { text: string; lines: number }) {
  const [open, setOpen] = useState(false);
  if (lines > FOLD_OVER && !open)
    return (
      <button type="button" className="vtt-lore-fold" onClick={() => setOpen(true)}>
        {lines} unchanged lines
      </button>
    );
  return <pre className="vtt-lore-same">{text}</pre>;
}

/**
 * The DM's notes, whole, with what Lore Import suggests marked in place: what a suggestion replaces in red above what
 * it writes in green, each its own decision. Unchanged text folds. The suggestions are kept to a section at a time by
 * the build, so a change is never split.
 */
export function NoteDiff({
  body,
  items,
  onAnswer,
  onBuildAgain,
}: {
  body: string;
  items: readonly LoreReviewItem[];
  onAnswer: (item: LoreReviewItem, a: LoreAnswer) => void;
  onBuildAgain: () => void;
}) {
  const [rendered, setRendered] = useState(false);
  const view = noteView(body, items);
  return (
    <div className="vtt-lore-note">
      <div className="vtt-form-row">
        <Button size="1" variant="soft" color="gray" onClick={() => setRendered(!rendered)}>
          {rendered ? 'Changes' : 'Rendered'}
        </Button>
      </div>
      {rendered ? (
        <div className="vtt-lore-rendered">
          <NotesMarkdown
            text={view.map((s) => (s.kind === 'same' ? s.text : s.added)).join('\n\n')}
          />
        </div>
      ) : (
        view.map((segment, i) => {
          if (segment.kind === 'same')
            return <Same key={i} text={segment.text} lines={segment.lines} />;
          const item = items.find((x) => x.id === segment.itemId)!;
          return (
            <section key={segment.itemId} className="vtt-lore-change">
              <b>{segment.section}</b>
              {segment.removed && <pre className="vtt-lore-removed">{segment.removed}</pre>}
              <pre className="vtt-lore-added">{segment.added}</pre>
              <small className="vtt-muted">
                From {item.sources.map((s) => s.title).join(', ')}
                {segment.outOfDate && ' · this section has changed since it was suggested'}
              </small>
              <div className="vtt-form-row">
                {segment.outOfDate ? (
                  <Button size="1" onClick={onBuildAgain}>
                    Build again
                  </Button>
                ) : (
                  <Button size="1" onClick={() => onAnswer(item, { answer: 'accept' })}>
                    Accept
                  </Button>
                )}
                <Button
                  size="1"
                  variant="soft"
                  color="gray"
                  onClick={() => onAnswer(item, { answer: 'skip' })}
                >
                  Decline
                </Button>
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
