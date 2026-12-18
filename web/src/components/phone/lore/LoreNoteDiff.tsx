import { Button, Flex, Text } from '@radix-ui/themes';
import { noteView, type LoreReviewItem } from '@vtt-chat-app/shared';
import { useState } from 'react';

/** An unchanged stretch longer than this folds away. */
const FOLD_OVER = 3;

function Same({ text, lines }: { text: string; lines: number }) {
  const [open, setOpen] = useState(false);
  if (lines > FOLD_OVER && !open)
    return (
      <button type="button" className="lore-fold" onClick={() => setOpen(true)}>
        {lines} unchanged lines
      </button>
    );
  return <pre className="lore-same">{text}</pre>;
}

/**
 * The DM's notes, whole, with what Lore Import suggests marked in place: what a suggestion replaces in red above what
 * it writes in green, each its own decision. Unchanged text folds. A change whose section the DM has edited since can
 * only be declined: the Transmute screen makes it again from the new text.
 */
export function LoreNoteDiff({
  body,
  items,
  onAnswer,
}: {
  body: string;
  items: readonly LoreReviewItem[];
  onAnswer: (item: LoreReviewItem, kind: 'accept' | 'skip') => void;
}) {
  return (
    <Flex direction="column" gap="2" className="lore-note">
      {noteView(body, items).map((segment, i) => {
        if (segment.kind === 'same')
          return <Same key={i} text={segment.text} lines={segment.lines} />;
        const item = items.find((x) => x.id === segment.itemId)!;
        return (
          <section key={segment.itemId} className="lore-change">
            <Text size="2" weight="medium">
              {segment.section}
            </Text>
            {segment.removed && <pre className="lore-removed">{segment.removed}</pre>}
            <pre className="lore-added">{segment.added}</pre>
            <Text size="1" color="gray">
              From {item.sources.map((s) => s.title).join(', ')}
            </Text>
            {segment.outOfDate && (
              <Text size="2" color="amber">
                That section has changed since this was suggested. Decline it, or Transmute again.
              </Text>
            )}
            <Flex gap="2" className="lore-answers">
              <Button size="3" variant="soft" color="gray" onClick={() => onAnswer(item, 'skip')}>
                Decline
              </Button>
              {!segment.outOfDate && (
                <Button size="3" onClick={() => onAnswer(item, 'accept')}>
                  Accept
                </Button>
              )}
            </Flex>
          </section>
        );
      })}
    </Flex>
  );
}
