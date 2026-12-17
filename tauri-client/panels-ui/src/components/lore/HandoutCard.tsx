import { Button } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';

import { NotesMarkdown } from '../notes/NotesMarkdown.js';

type Item = Extract<LoreReviewItem, { kind: 'handout' }>;

/** A handout draft: text cut out of a source, or one of the DM's pictures. */
export function HandoutCard({
  item,
  onAccept,
  onDecline,
}: {
  item: Item;
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <article className="vtt-lore-card">
      <header>
        <b>{item.title}</b>
        <small className="vtt-muted">
          {item.body === null ? 'Picture handout' : 'Handout'} · from{' '}
          {item.sources.map((s) => s.title).join(', ')}
        </small>
      </header>
      {item.body !== null && (
        <blockquote className="vtt-lore-quote">
          <NotesMarkdown text={item.body} />
        </blockquote>
      )}
      <span className="vtt-muted">Saved as a draft. Players see it when you share it.</span>
      <div className="vtt-form-row">
        <Button size="1" onClick={onAccept}>
          Accept
        </Button>
        <Button size="1" variant="soft" color="gray" onClick={onDecline}>
          Decline
        </Button>
      </div>
    </article>
  );
}
