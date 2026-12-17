import { Button } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';

import { NotesMarkdown } from '../notes/NotesMarkdown.js';

type Item = Extract<LoreReviewItem, { kind: 'notes' }>;

/** A suggested section of the DM's notes: what is there now, and what it would say. */
export function NotesCard({
  item,
  onAccept,
  onDecline,
  onBuildAgain,
}: {
  item: Item;
  onAccept: () => void;
  onDecline: () => void;
  onBuildAgain: () => void;
}) {
  return (
    <article className="vtt-lore-card">
      <header>
        <b>Notes: {item.section}</b>
        <small className="vtt-muted">From {item.sources.map((s) => s.title).join(', ')}</small>
      </header>
      {item.before && (
        <div>
          <small className="vtt-muted">Now</small>
          <NotesMarkdown text={item.before} />
        </div>
      )}
      <div>
        <small className="vtt-muted">Suggested</small>
        <NotesMarkdown text={item.after} />
      </div>
      {item.outOfDate && (
        <span className="vtt-muted">You have changed this section since it was suggested.</span>
      )}
      <div className="vtt-form-row">
        {item.outOfDate ? (
          <Button size="1" onClick={onBuildAgain}>
            Build again
          </Button>
        ) : (
          <Button size="1" onClick={onAccept}>
            Accept
          </Button>
        )}
        <Button size="1" variant="soft" color="gray" onClick={onDecline}>
          Decline
        </Button>
      </div>
    </article>
  );
}
