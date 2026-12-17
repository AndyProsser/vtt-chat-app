import { Button, Flex, Text } from '@radix-ui/themes';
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
import { gmNotes } from '../../../lib/phone/phoneApi.js';
import { LoreLootBatch } from './LoreLootBatch.js';
import { LoreNoteDiff } from './LoreNoteDiff.js';
import { LORE_STAGE_LABELS, LoreStepper } from './LoreStepper.js';
import { LoreSuggestion } from './LoreSuggestion.js';

/**
 * The suggestions a build left, a stage at a time (notes, memory, handouts, loot). Notes are the whole note with each
 * change marked; the rest come one at a time. Each answer is saved as it is tapped, so the DM can stop after any number
 * of them and carry on here or on another device.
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
  // Null when the notes could not be read: the other stages do not need them.
  const [noteBody, setNoteBody] = useState<string | null>(null);
  const [pick, setPick] = useState<number>();
  const [error, setError] = useState<string>();
  const busy = useRef(false);

  // The note is read with the list, so a section changed meanwhile shows as out of date.
  const load = useCallback(
    () =>
      Promise.allSettled([loreReviewItems(campaignId), gmNotes(campaignId)]).then(
        ([review, notes]) => {
          if (review.status === 'rejected') {
            const e: unknown = review.reason;
            return setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
          }
          setItems(review.value);
          setNoteBody(notes.status === 'fulfilled' ? notes.value.body : null);
        },
      ),
    [campaignId],
  );
  useEffect(() => void load(), [load, rev]);

  const [wanted, setWanted] = useState<LoreStage>('notes');
  const stages = loreStages(items ?? []);
  // The stage asked for, or the next one with something waiting when it has emptied.
  const shown =
    stages.find((s) => LORE_STAGES.indexOf(s.stage) >= LORE_STAGES.indexOf(wanted)) ?? stages[0];
  // The note comes first: answering which of two sources is right changes a section, which would make a change to
  // the same section stale. Once the note's changes are answered, the contradictions follow one card at a time.
  const diffMode = shown?.stage === 'notes' && shown.items.some((i) => i.kind === 'notes');
  // Loot is one screen of tick boxes, and notes are the note itself; the rest are one card at a time.
  const item = diffMode || shown?.stage === 'loot' ? undefined : shown?.items[0];

  const answerItem = useCallback(
    async (target: LoreReviewItem, kind: 'accept' | 'skip') => {
      if (busy.current) return;
      let body: LoreAnswer = { answer: 'skip' };
      if (kind === 'accept') {
        if (target.kind === 'contradiction') {
          if (pick === undefined) return setError('Pick one first.');
          body = { answer: 'accept', pick };
        } else body = { answer: 'accept' };
      }
      busy.current = true;
      setError(undefined);
      try {
        await answerLore(campaignId, target.id, body);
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
    [campaignId, pick, load, onAnswered],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!item || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      // Not while typing, and not when Enter already belongs to a focused button or link.
      const target = e.target as Element;
      if (target.closest?.('input, textarea, select, button, a, [contenteditable]')) return;
      if (e.key === 'Enter') void answerItem(item, 'accept');
      else if (e.key === 'd' || e.key === 'D') void answerItem(item, 'skip');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [answerItem, item]);

  if (items === undefined)
    return <Text color={error ? 'red' : 'gray'}>{error ?? 'Loading the suggestions…'}</Text>;
  if (!shown)
    return (
      <Text color="gray" as="p" align="center">
        Nothing left to review.
      </Text>
    );
  return (
    <Flex direction="column" gap="3" className="lore-review">
      <LoreStepper
        stages={stages.map((s) => ({ stage: s.stage, count: s.items.length }))}
        current={shown.stage}
        onSelect={setWanted}
      />
      <Text size="2" color="gray" align="center" role="status">
        {shown.items.length} left in {LORE_STAGE_LABELS[shown.stage]}
      </Text>
      {item ? (
        <>
          <LoreSuggestion item={item} pick={pick} onPick={setPick} />
          {error && (
            <Text size="2" color="red" role="alert">
              {error}
            </Text>
          )}
          <Flex gap="2" className="lore-answers">
            <Button
              size="4"
              variant="soft"
              color="gray"
              onClick={() => void answerItem(item, 'skip')}
            >
              Decline
            </Button>
            <Button size="4" onClick={() => void answerItem(item, 'accept')}>
              {item.kind === 'contradiction' ? 'Use this' : 'Accept'}
            </Button>
          </Flex>
        </>
      ) : shown.stage === 'loot' ? (
        <>
          <LoreLootBatch
            campaignId={campaignId}
            items={shown.items}
            onDone={() => {
              void load();
              onAnswered?.();
            }}
          />
          {error && (
            <Text size="2" color="red" role="alert">
              {error}
            </Text>
          )}
        </>
      ) : (
        <>
          {noteBody === null ? (
            <Text size="2" color="gray">
              Your notes could not be read, so the changes to them cannot be shown. The other stages
              still work.
            </Text>
          ) : (
            <LoreNoteDiff
              body={noteBody}
              items={shown.items}
              onAnswer={(target, kind) => void answerItem(target, kind)}
            />
          )}
          {error && (
            <Text size="2" color="red" role="alert">
              {error}
            </Text>
          )}
        </>
      )}
      <Text size="1" color="gray" align="center">
        Stop whenever you like. The rest will wait.
      </Text>
    </Flex>
  );
}
