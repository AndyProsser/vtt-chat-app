import { Button, RadioGroup } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { useState } from 'react';

type Item = Extract<LoreReviewItem, { kind: 'contradiction' }>;

/** Two of the DM's sources disagree: they pick which version goes into the notes, or neither. */
export function ContradictionCard({
  item,
  onAccept,
  onDecline,
}: {
  item: Item;
  onAccept: (pick: number) => void;
  onDecline: () => void;
}) {
  const [pick, setPick] = useState<string>('');
  return (
    <article className="vtt-lore-card">
      <header>
        <b>Which is right: {item.about}?</b>
        <small className="vtt-muted">
          Notes: {item.section} · from {item.sources.map((s) => s.title).join(', ')}
        </small>
      </header>
      <RadioGroup.Root size="1" value={pick} onValueChange={setPick}>
        {item.options.map((option, i) => (
          <RadioGroup.Item key={i} value={String(i)}>
            {option.text}
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      <div className="vtt-form-row">
        <Button size="1" disabled={pick === ''} onClick={() => onAccept(Number(pick))}>
          Accept
        </Button>
        <Button size="1" variant="soft" color="gray" onClick={onDecline}>
          Neither
        </Button>
      </div>
    </article>
  );
}
