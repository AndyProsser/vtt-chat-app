import { Button } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';

type Item = Extract<LoreReviewItem, { kind: 'loot' }>;

/** Treasure found in a source, for the DM's shelf. */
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
        <b>{item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name}</b>
        <small className="vtt-muted">
          Loot · from {item.sources.map((s) => s.title).join(', ')}
        </small>
      </header>
      {item.description && <span>{item.description}</span>}
      <span className="vtt-muted">
        Goes on your prepared loot. Players see it when you drop it.
      </span>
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
