import { Button, Checkbox, Flex, Text } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { useState } from 'react';

import { ApiError } from '../../../lib/api.js';
import { answerLore } from '../../../lib/phone/lore.js';

/**
 * Treasure found in the sources, on one screen: every row starts ticked, and one button adds what is ticked and
 * declines what is not. Added loot goes on the DM's prepared shelf; players see it only when the DM drops it.
 */
export function LoreLootBatch({
  campaignId,
  items,
  onDone,
}: {
  campaignId: string;
  items: readonly LoreReviewItem[];
  /** Every row has been answered (or refused): read the list again. */
  onDone: () => void;
}) {
  // Unticked rows, not ticked ones: a row that arrives later starts ticked.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState(0);
  const [working, setWorking] = useState(false);
  const ticked = items.filter((i) => !off.has(i.id));
  const unticked = items.filter((i) => off.has(i.id));

  function toggle(id: string, on: boolean) {
    const next = new Set(off);
    if (on) next.delete(id);
    else next.add(id);
    setOff(next);
  }

  async function answer(item: LoreReviewItem, accept: boolean): Promise<boolean> {
    try {
      await answerLore(campaignId, item.id, { answer: accept ? 'accept' : 'skip' });
      return true;
    } catch (e) {
      // Already answered on another device: the list is the truth either way.
      return e instanceof ApiError && e.status === 409;
    }
  }

  async function submit() {
    if (working) return;
    setWorking(true);
    let refusals = 0;
    // Every row is answered even if one fails: the failed ones stay listed to try again.
    for (const item of ticked) if (!(await answer(item, true))) refusals++;
    for (const item of unticked) if (!(await answer(item, false))) refusals++;
    setRefused(refusals);
    setWorking(false);
    onDone();
  }

  const label =
    ticked.length === 0
      ? `Decline ${unticked.length}`
      : unticked.length === 0
        ? `Add ${ticked.length}`
        : `Add ${ticked.length}, decline ${unticked.length}`;
  return (
    <Flex direction="column" gap="2" className="lore-loot">
      {items.map((item) =>
        item.kind === 'loot' ? (
          <label key={item.id} className="lore-loot-row">
            <Checkbox
              size="3"
              checked={!off.has(item.id)}
              onCheckedChange={(on) => toggle(item.id, on === true)}
            />
            <span className="lore-loot-what">
              <Text weight="medium">
                {item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name}
              </Text>
              {item.description && <Text size="2">{item.description}</Text>}
              <Text size="1" color="gray">
                From {item.sources.map((s) => s.title).join(', ')}
              </Text>
            </span>
          </label>
        ) : null,
      )}
      <Text size="1" color="gray">
        Goes on your prepared loot. Players see it when you drop it.
      </Text>
      {refused > 0 && (
        <Text size="2" color="red" role="alert">
          {refused === 1 ? '1 row' : `${refused} rows`} could not be answered and{' '}
          {refused === 1 ? 'is' : 'are'} still listed. The rest were.
        </Text>
      )}
      <Button size="4" loading={working} onClick={() => void submit()}>
        {label}
      </Button>
    </Flex>
  );
}
