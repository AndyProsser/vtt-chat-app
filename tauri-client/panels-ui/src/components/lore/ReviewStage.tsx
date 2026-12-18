import type { LoreAnswer, LoreReviewItem, LoreStage } from '@vtt-chat-app/shared';

import { ContradictionCard } from './ContradictionCard.js';
import { HandoutCard } from './HandoutCard.js';
import { LootCard } from './LootCard.js';
import { MemoryCard } from './MemoryCard.js';
import { NoteDiff } from './NoteDiff.js';

interface Props {
  stage: LoreStage;
  items: readonly LoreReviewItem[];
  /** Sends one answer for each of these, one after another, stopping at the first the server refuses (false). */
  give: (list: readonly LoreReviewItem[], a: LoreAnswer) => Promise<boolean>;
  /** The DM's notes as they are now, for the Notes stage; null when they could not be read. */
  noteBody: string | null;
  onBuildAgain: () => void;
}

/**
 * What one tap on Accept all would take in this stage, or null when there is no such button. Notes written into empty
 * sections cannot overwrite anything, so they can be taken together; a section with something in it is judged on its own.
 */
export function acceptAllItems(
  stage: LoreStage,
  items: readonly LoreReviewItem[],
): readonly LoreReviewItem[] | null {
  if (stage === 'notes') {
    const notes = items.filter((i) => i.kind === 'notes');
    const allEmpty = notes.length > 1 && notes.every((i) => i.before === '' && !i.outOfDate);
    return allEmpty ? notes : null;
  }
  return (stage === 'memory' || stage === 'handouts' || stage === 'loot') && items.length > 1
    ? items
    : null;
}

/** One stage of the review, shown the way its kind of suggestion is best judged. */
export function ReviewStage({ stage, items, give, noteBody, onBuildAgain }: Props) {
  const notes = items.filter((i) => i.kind === 'notes');
  return (
    <>
      {/* The note first: answering which source is right changes a section, and would make its suggestion stale. */}
      {notes.length > 0 &&
        (noteBody === null ? (
          <span className="vtt-muted">
            Your notes could not be read, so the changes to them cannot be shown. The other stages
            still work.
          </span>
        ) : (
          <NoteDiff
            body={noteBody}
            items={notes}
            onAnswer={(item, a) => void give([item], a)}
            onBuildAgain={onBuildAgain}
          />
        ))}
      {stage === 'notes' &&
        items
          .filter((i) => i.kind === 'contradiction')
          .map((item) => (
            <ContradictionCard
              key={item.id}
              item={item}
              onAccept={(pick) => void give([item], { answer: 'accept', pick })}
              onDecline={() => void give([item], { answer: 'skip' })}
            />
          ))}
      {items.map((item) => {
        const common = {
          onAccept: () => void give([item], { answer: 'accept' }),
          onDecline: () => void give([item], { answer: 'skip' }),
        };
        switch (item.kind) {
          case 'memory':
            return <MemoryCard key={item.id} item={item} {...common} />;
          case 'handout':
            return <HandoutCard key={item.id} item={item} {...common} />;
          case 'loot':
            return <LootCard key={item.id} item={item} {...common} />;
          default:
            return null;
        }
      })}
    </>
  );
}
