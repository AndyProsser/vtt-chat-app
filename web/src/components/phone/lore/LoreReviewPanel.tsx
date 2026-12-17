import { Button, Callout, Flex, Text } from '@radix-ui/themes';
import type { LoreAnswer, LoreReviewItem } from '@vtt-chat-app/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../../../lib/api.js';
import { answerLore, loreReviewItems } from '../../../lib/phone/lore.js';
import { LoreSuggestion } from './LoreSuggestion.js';

/**
 * The suggestions a build left, one at a time. Each answer is saved as it is tapped, so the DM can stop after any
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

  const item = items?.[0];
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
      else if (e.key === 's' || e.key === 'S') void answer('skip');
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
      <Text size="2" color="gray" align="center" role="status">
        {items.length} left
      </Text>
      <LoreSuggestion item={item} pick={pick} onPick={setPick} />
      {stale && (
        <Callout.Root color="amber">
          <Callout.Text>
            You've changed that section since this was suggested. Skip it, or Build again.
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
          Skip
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
