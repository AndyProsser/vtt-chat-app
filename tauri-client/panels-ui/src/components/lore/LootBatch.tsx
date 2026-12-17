import { Button, Checkbox } from '@radix-ui/themes';
import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { useRef, useState } from 'react';

interface Props {
  /** The loot suggestions waiting. */
  items: readonly LoreReviewItem[];
  /** Answers these, one after another; false when the server refused one. */
  give: (list: readonly LoreReviewItem[], a: LoreAnswer) => Promise<boolean>;
  busy: boolean;
}

/**
 * Treasure found in the sources, on one screen: every row starts ticked, and one button adds what is ticked and
 * declines what is not. Added loot goes on the DM's prepared shelf; players see it only when the DM drops it.
 */
export function LootBatch({ items, give, busy }: Props) {
  // Unticked rows, not ticked ones: a row that arrives later starts ticked.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState(0);
  // The parent's busy flag drops between rows, so a second press could start the same rows again.
  const running = useRef(false);
  const [working, setWorking] = useState(false);
  const ticked = items.filter((i) => !off.has(i.id));
  const unticked = items.filter((i) => off.has(i.id));

  function toggle(id: string, on: boolean) {
    const next = new Set(off);
    if (on) next.delete(id);
    else next.add(id);
    setOff(next);
  }

  async function submit() {
    if (running.current) return;
    running.current = true;
    setWorking(true);
    let refusals = 0;
    // Every row is answered even if one is refused: the refused ones stay listed to try again.
    for (const item of ticked) if (!(await give([item], { answer: 'accept' }))) refusals++;
    for (const item of unticked) if (!(await give([item], { answer: 'skip' }))) refusals++;
    setRefused(refusals);
    running.current = false;
    setWorking(false);
  }

  const label =
    ticked.length === 0
      ? `Decline ${unticked.length}`
      : unticked.length === 0
        ? `Add ${ticked.length}`
        : `Add ${ticked.length}, decline ${unticked.length}`;
  return (
    <div className="vtt-lore-loot">
      {items.map((item) =>
        item.kind === 'loot' ? (
          <label key={item.id} className="vtt-lore-loot-row">
            <Checkbox
              size="1"
              checked={!off.has(item.id)}
              onCheckedChange={(on) => toggle(item.id, on === true)}
            />
            <span className="vtt-lore-loot-what">
              <b>{item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name}</b>
              {item.description && <span>{item.description}</span>}
              <small className="vtt-muted">
                From {item.sources.map((s) => s.title).join(', ')}
              </small>
            </span>
          </label>
        ) : null,
      )}
      <span className="vtt-muted">
        Goes on your prepared loot. Players see it when you drop it.
      </span>
      {refused > 0 && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {refused === 1 ? '1 row' : `${refused} rows`} could not be answered and{' '}
          {refused === 1 ? 'is' : 'are'} still listed. The rest were.
        </div>
      )}
      <div className="vtt-form-row">
        <Button size="1" loading={busy || working} onClick={() => void submit()}>
          {label}
        </Button>
      </div>
    </div>
  );
}
