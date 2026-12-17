import { Button } from '@radix-ui/themes';
import type { LoreAnswer, LoreReviewItem, LoreStage } from '@vtt-chat-app/shared';

import { ContradictionCard } from './ContradictionCard.js';
import { HandoutCard } from './HandoutCard.js';
import { LootCard } from './LootCard.js';
import { MemoryCard } from './MemoryCard.js';
import { NotesCard } from './NotesCard.js';

interface Props {
  stage: LoreStage;
  items: readonly LoreReviewItem[];
  /** Sends one answer for each of these, one after another, stopping at the first the server refuses. */
  give: (list: readonly LoreReviewItem[], a: LoreAnswer) => Promise<void>;
  busy: boolean;
  onBuildAgain: () => void;
}

/** One stage of the review, shown the way its kind of suggestion is best judged. */
export function ReviewStage({ stage, items, give, busy, onBuildAgain }: Props) {
  const notes = items.filter((i) => i.kind === 'notes');
  // Notes written into empty sections cannot overwrite anything, so one tap takes them all.
  const allEmpty = notes.length > 1 && notes.every((i) => i.before === '' && !i.outOfDate);
  const many = (stage === 'memory' || stage === 'handouts') && items.length > 1;
  return (
    <>
      {(many || (stage === 'notes' && allEmpty)) && (
        <div className="vtt-form-row">
          <Button
            size="1"
            loading={busy}
            onClick={() => void give(many ? items : notes, { answer: 'accept' })}
          >
            Accept all
          </Button>
        </div>
      )}
      {items.map((item) => {
        const common = {
          onAccept: () => void give([item], { answer: 'accept' }),
          onDecline: () => void give([item], { answer: 'skip' }),
        };
        switch (item.kind) {
          case 'notes':
            return <NotesCard key={item.id} item={item} {...common} onBuildAgain={onBuildAgain} />;
          case 'memory':
            return <MemoryCard key={item.id} item={item} {...common} />;
          case 'contradiction':
            return (
              <ContradictionCard
                key={item.id}
                item={item}
                onAccept={(pick) => void give([item], { answer: 'accept', pick })}
                onDecline={common.onDecline}
              />
            );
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
