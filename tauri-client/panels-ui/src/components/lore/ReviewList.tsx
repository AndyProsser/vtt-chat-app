import { Button, Dialog } from '@radix-ui/themes';
import {
  LORE_STAGES,
  loreStages,
  type LoreAnswer,
  type LoreReviewItem,
  type LoreStage,
} from '@vtt-chat-app/shared';
import { ListChecks } from 'lucide-react';
import { useState } from 'react';

import { useLoreReview } from '../../hooks/useLoreReview.js';
import { ToolButton } from '../ToolButton.js';
import { AcceptAllButton } from './ReviewActions.js';
import { acceptAllItems, ReviewStage } from './ReviewStage.js';
import { ReviewStepper } from './ReviewStepper.js';

interface Props {
  /** How many suggestions wait, from the overview. */
  waiting: number;
  /** An answer was given: the notes and the overview may be different now. */
  onChanged: () => void;
  onBuildAgain: () => void;
}

function Cards({ onChanged, onBuildAgain }: Omit<Props, 'waiting'>) {
  const { items, noteBody, error, answer } = useLoreReview();
  const [busy, setBusy] = useState(false);
  const [wanted, setWanted] = useState<LoreStage>('notes');

  async function give(list: readonly LoreReviewItem[], a: LoreAnswer): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      // One after another: accepted sections are written into the same page. A refusal ends the run.
      for (const item of list) if (!(await answer(item.id, a))) return false;
      return true;
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  const stages = loreStages(items);
  // The stage asked for, or the next one with something waiting when it has emptied.
  const shown =
    stages.find((s) => LORE_STAGES.indexOf(s.stage) >= LORE_STAGES.indexOf(wanted)) ?? stages[0];
  const all = shown ? acceptAllItems(shown.stage, shown.items) : null;
  return (
    <>
      <div className="vtt-lore-title-row">
        <Dialog.Title size="3">Suggested changes</Dialog.Title>
        {all && (
          <AcceptAllButton loading={busy} onClick={() => void give(all, { answer: 'accept' })} />
        )}
      </div>
      <Dialog.Description size="1" color="gray">
        From your Lore Import. Nothing is changed until you accept it.
      </Dialog.Description>
      <div className="vtt-lore-cards">
        {shown && (
          <>
            <ReviewStepper
              stages={stages.map((s) => ({ stage: s.stage, count: s.items.length }))}
              current={shown.stage}
              onSelect={setWanted}
            />
            <ReviewStage
              stage={shown.stage}
              items={shown.items}
              give={give}
              noteBody={noteBody}
              onBuildAgain={onBuildAgain}
            />
          </>
        )}
        {!shown && !error && <span className="vtt-muted">Nothing left to review.</span>}
        {error && (
          <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
            {error}
          </div>
        )}
      </div>
    </>
  );
}

/** The way into the review: a count, and the suggestions in a dialog to accept or decline. */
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
