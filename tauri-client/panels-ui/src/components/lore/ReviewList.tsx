import { Button, Dialog } from '@radix-ui/themes';
import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { ListChecks } from 'lucide-react';
import { useState } from 'react';

import { useLoreReview } from '../../hooks/useLoreReview.js';
import { ToolButton } from '../ToolButton.js';
import { ContradictionCard } from './ContradictionCard.js';
import { HandoutCard } from './HandoutCard.js';
import { LootCard } from './LootCard.js';
import { MemoryCard } from './MemoryCard.js';
import { NotesCard } from './NotesCard.js';

interface Props {
  /** How many suggestions wait, from the overview. */
  waiting: number;
  /** An answer was given: the notes and the overview may be different now. */
  onChanged: () => void;
  onBuildAgain: () => void;
}

function Cards({ onChanged, onBuildAgain }: Omit<Props, 'waiting'>) {
  const { items, error, answer } = useLoreReview();
  const [busy, setBusy] = useState(false);

  async function give(list: readonly LoreReviewItem[], a: LoreAnswer) {
    if (busy) return;
    setBusy(true);
    try {
      // One after another: accepted sections are written into the same page.
      for (const item of list) await answer(item.id, a);
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  const notes = items.filter((i) => i.kind === 'notes');
  const allEmpty = notes.length > 1 && notes.every((i) => i.before === '' && !i.outOfDate);
  return (
    <div className="vtt-lore-cards">
      {allEmpty && (
        <div className="vtt-form-row">
          <Button size="1" loading={busy} onClick={() => void give(notes, { answer: 'accept' })}>
            Accept all
          </Button>
        </div>
      )}
      {items.map((item) => {
        const common = {
          onAccept: () => void give([item], { answer: 'accept' }),
          onSkip: () => void give([item], { answer: 'skip' }),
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
                onSkip={common.onSkip}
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
      {items.length === 0 && !error && <span className="vtt-muted">Nothing left to look at.</span>}
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
    </div>
  );
}

/** The way into the review: a count, and the suggestions in a dialog to accept or skip. */
export function ReviewList({ waiting, onChanged, onBuildAgain }: Props) {
  const [open, setOpen] = useState(false);
  if (waiting === 0 && !open) return null;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger>
        <ToolButton
          label={waiting === 1 ? '1 suggested change' : `${waiting} suggested changes`}
          badge={waiting}
        >
          <ListChecks size={14} />
        </ToolButton>
      </Dialog.Trigger>
      <Dialog.Content size="2" maxWidth="560px">
        <Dialog.Title size="3">Suggested changes</Dialog.Title>
        <Dialog.Description size="1" color="gray">
          From your Lore Import. Nothing is changed until you accept it.
        </Dialog.Description>
        <Cards onChanged={onChanged} onBuildAgain={onBuildAgain} />
        <div className="vtt-form-row vtt-lore-close">
          <Dialog.Close>
            <Button size="1" variant="soft" color="gray">
              Close
            </Button>
          </Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}
