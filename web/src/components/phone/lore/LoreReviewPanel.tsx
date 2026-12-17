import { Button, Callout, Flex, Text } from '@radix-ui/themes';
import {
  LORE_STAGES,
  loreStages,
  type LoreAnswer,
  type LoreReviewItem,
  type LoreStage,
} from '@vtt-chat-app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../../../lib/api.js';
import { answerLore, loreReviewItems } from '../../../lib/phone/lore.js';
import { LORE_STAGE_LABELS, LoreStepper } from './LoreStepper.js';
import { LoreSuggestion } from './LoreSuggestion.js';

/**
 * The suggestions a build left, a stage at a time (notes, memory, handouts, loot), one at a time within it. Each answer is saved as it is tapped, so the DM can stop after any
 * number of them and carry on here or on another device.
 */
export function LoreReviewPanel({
  campaignId,
  rev,
  onAnswered,
}: {
  campaignId: string;
  /** Changes when there may be new suggestions. */
  rev: number;
  onAnswered?: () => void;
}) {
  const [items, setItems] = useState<LoreReviewItem[]>();
  const [pick, setPick] = useState<number>();
  const [error, setError] = useState<string>();
  const busy = useRef(false);

  const load = useCallback(
    () =>
      loreReviewItems(campaignId).then(setItems, (e: unknown) =>
        setError(e instanceof ApiError ? e.message : 'Could not reach the server.'),
      ),
    [campaignId],
  );
  useEffect(() => void load(), [load, rev]);

  const [wanted, setWanted] = useState<LoreStage>('notes');
  const stages = loreStages(items ?? []);
  // The stage asked for, or the next one with something waiting when it has emptied.
  const shown =
    stages.find((s) => LORE_STAGES.indexOf(s.stage) >= LORE_STAGES.indexOf(wanted)) ?? stages[0];
  const item = shown?.items[0];
  const stale = item?.kind === 'notes' && item.outOfDate;

  const answer = useCallback(
    async (kind: 'accept' | 'skip') => {
      if (!item || busy.current) return;
      let body: LoreAnswer = { answer: 'skip' };
      if (kind === 'accept') {
        if (stale) return;
        if (item.kind === 'contradiction') {
          if (pick === undefined) return setError('Pick one first.');
          body = { answer: 'accept', pick };
        } else body = { answer: 'accept' };
      }
      busy.current = true;
      setError(undefined);
      try {
        await answerLore(campaignId, item.id, body);
      } catch (e) {
        // A conflict is usually "answered on another device": the list below is the truth either way.
        if (!(e instanceof ApiError && e.status === 409))
          setError(e instanceof ApiError ? e.message : 'Could not reach the server. Try again.');
      }
      setPick(undefined);
      await load();
      busy.current = false;
      onAnswered?.();
    },
    [campaignId, item, stale, pick, load, onAnswered],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      // Not while typing, and not when Enter already belongs to a focused button or link.
      const target = e.target as Element;
      if (target.closest?.('input, textarea, select, button, a, [contenteditable]')) return;
      if (e.key === 'Enter') void answer('accept');
      else if (e.key === 'd' || e.key === 'D') void answer('skip');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [answer]);

  if (items === undefined)
    return <Text color={error ? 'red' : 'gray'}>{error ?? 'Loading the suggestions…'}</Text>;
  if (!item)
    return (
      <Text color="gray" as="p" align="center">
        Nothing to review.
      </Text>
    );
  return (
    <Flex direction="column" gap="3" className="lore-review">
      <LoreStepper
        stages={stages.map((s) => ({ stage: s.stage, count: s.items.length }))}
        current={shown!.stage}
        onSelect={setWanted}
      />
      <Text size="2" color="gray" align="center" role="status">
        {shown!.items.length} left in {LORE_STAGE_LABELS[shown!.stage]}
      </Text>
      <LoreSuggestion item={item} pick={pick} onPick={setPick} />
      {stale && (
        <Callout.Root color="amber">
          <Callout.Text>
            You've changed that section since this was suggested. Decline it, or Build again.
          </Callout.Text>
        </Callout.Root>
      )}
      {error && (
        <Text size="2" color="red" role="alert">
          {error}
        </Text>
      )}
      <Flex gap="2" className="lore-answers">
        <Button size="4" variant="soft" color="gray" onClick={() => void answer('skip')}>
          Decline
        </Button>
        {!stale && (
          <Button size="4" onClick={() => void answer('accept')}>
            {item.kind === 'contradiction' ? 'Use this' : 'Accept'}
          </Button>
        )}
      </Flex>
      <Text size="1" color="gray" align="center">
        Stop whenever you like. The rest will wait.
      </Text>
    </Flex>
  );
}
