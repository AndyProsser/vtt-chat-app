import { Card, Flex, Text } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';

import { LazyMarkdown } from '../LazyMarkdown.js';

/** What one suggestion says. Plain text throughout: it was written by a model from files, and is only read here. */
export function LoreSuggestion({
  item,
  pick,
  onPick,
}: {
  item: LoreReviewItem;
  pick: number | undefined;
  onPick: (index: number) => void;
}) {
  const from = item.sources.map((s) => s.title).join(', ');
  if (item.kind === 'contradiction')
    return (
      <Flex direction="column" gap="2">
        <Text size="3" weight="medium">
          Which one is right about {item.about}?
        </Text>
        {item.options.map((option, i) => (
          <button
            key={i}
            type="button"
            className="lore-option"
            aria-pressed={pick === i}
            onClick={() => onPick(i)}
          >
            <span className="lore-words">{option.text}</span>
            <span className="lore-from">
              {item.sources.find((s) => s.id === option.sourceId)?.title ?? from}
            </span>
          </button>
        ))}
      </Flex>
    );
  const [heading, body, quote] = describe(item);
  return (
    <Card size="3">
      <Flex direction="column" gap="2">
        <Text size="1" color="gray">
          {heading}
        </Text>
        {item.kind === 'notes' || item.kind === 'handout' ? (
          <div className="lore-markdown">
            <LazyMarkdown text={body} rich />
          </div>
        ) : (
          <Text size="3" className="lore-words">
            {body}
          </Text>
        )}
        {quote && (
          <div className="lore-quote lore-markdown">
            <LazyMarkdown text={quote} rich />
          </div>
        )}
        <Text size="1" color="gray">
          From {from}
        </Text>
      </Flex>
    </Card>
  );
}

function describe(
  item: Exclude<LoreReviewItem, { kind: 'contradiction' }>,
): [heading: string, body: string, quote?: string] {
  switch (item.kind) {
    case 'notes':
      return [
        item.before
          ? `Change your notes, under ${item.section}`
          : `Add to notes, under ${item.section}`,
        item.after,
        item.excerpts.join('\n'),
      ];
    case 'memory':
      return [
        item.entryId ? `Update ${item.name} in memory` : `Remember ${item.name}`,
        [item.gist, item.aliases.length > 0 ? `Also called ${item.aliases.join(', ')}` : '']
          .filter(Boolean)
          .join('\n'),
        item.excerpt,
      ];
    case 'handout':
      return [
        `New handout, only you can see it until you show it: ${item.title}`,
        item.body ?? 'A picture',
      ];
    case 'loot':
      return [
        'Loot to have ready',
        [`${item.name}${item.quantity > 1 ? ` × ${item.quantity}` : ''}`, item.description]
          .filter(Boolean)
          .join('\n'),
      ];
    case 'whisper':
      return [item.recipientName ? `A whisper for ${item.recipientName}` : 'A whisper', item.text];
  }
}
