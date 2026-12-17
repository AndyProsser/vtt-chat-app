import { Button } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';

import { NotesMarkdown } from '../notes/NotesMarkdown.js';

type Item = Extract<LoreReviewItem, { kind: 'memory' }>;

/** A person, place or thing the build was not sure of: new to the DM's memory, or a change to something in it. */
export function MemoryCard({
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
        <b>{item.name}</b>
        <small className="vtt-muted">
          {item.entryId === null ? 'New in memory' : 'Change to something in your memory'} · from{' '}
          {item.sources.map((s) => s.title).join(', ')}
        </small>
      </header>
      {item.gist && <span>{item.gist}</span>}
      {item.aliases.length > 0 && (
        <span className="vtt-muted">Also called {item.aliases.join(', ')}</span>
      )}
      {item.excerpt && (
        <blockquote className="vtt-lore-quote">
          <NotesMarkdown text={item.excerpt} />
        </blockquote>
      )}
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
