import type { LoreReviewItem } from '@vtt-chat-app/shared';

import { ReviewActions } from './ReviewActions.js';

type Item = Extract<LoreReviewItem, { kind: 'loot' }>;

/** Treasure found in a source. Accepting puts it on the DM's prepared shelf; players see it only when it is dropped. */
export function LootCard({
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
        <div>
          <b>{item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name}</b>
          <small className="vtt-muted">
            Loot · from {item.sources.map((s) => s.title).join(', ')}
          </small>
        </div>
        <ReviewActions onAccept={onAccept} onDecline={onDecline} />
      </header>
      {item.description && <span>{item.description}</span>}
      <span className="vtt-muted">
        Goes on your prepared loot. Players see it when you drop it.
      </span>
    </article>
  );
}
