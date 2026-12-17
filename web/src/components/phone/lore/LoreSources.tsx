import { Badge, Button, Flex, Text, TextArea } from '@radix-ui/themes';
import type { LoreSource } from '@vtt-chat-app/shared';
import { useState } from 'react';

import { useConfirmClick } from '../../../hooks/useConfirmClick.js';
import { ApiError } from '../../../lib/api.js';
import {
  deleteLoreSource,
  readLoreSource,
  retryLoreSource,
  saveLoreText,
  sourceState,
} from '../../../lib/phone/lore.js';

/** The campaign's sources, newest first. Tap one to read or fix its words, try it again, or delete it. */
export function LoreSources({
  campaignId,
  sources,
  onChanged,
}: {
  campaignId: string;
  sources: readonly LoreSource[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<string>();
  if (sources.length === 0)
    return (
      <Text size="2" color="gray" as="p" align="center">
        Talk, or add a file, a photo of your notes, or some text.
      </Text>
    );
  return (
    <ul className="lore-sources" aria-label="Sources">
      {[...sources].reverse().map((s) => {
        const state = sourceState(s);
        return (
          <li key={s.id}>
            <button
              type="button"
              className="lore-source"
              aria-expanded={open === s.id}
              onClick={() => setOpen(open === s.id ? undefined : s.id)}
            >
              <span className="lore-source-title">{s.title}</span>
              <Badge color={state.color}>{state.label}</Badge>
            </button>
            {open === s.id && (
              <SourceDetail
                campaignId={campaignId}
                source={s}
                onChanged={onChanged}
                onClose={() => setOpen(undefined)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SourceDetail({
  campaignId,
  source,
  onChanged,
  onClose,
}: {
  campaignId: string;
  source: LoreSource;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState<string>();
  const [error, setError] = useState<string>();
  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(undefined);
    try {
      await call();
      after?.();
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
    }
  }
  const remove = useConfirmClick(() => run(() => deleteLoreSource(campaignId, source.id), onClose));
  return (
    <Flex direction="column" gap="2" className="lore-source-detail">
      {text !== undefined && (
        <TextArea
          aria-label={`The words of ${source.title}`}
          value={text}
          rows={8}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <Flex gap="2" wrap="wrap">
        {source.status === 'ready' &&
          (text === undefined ? (
            <Button
              variant="soft"
              onClick={() =>
                void readLoreSource(campaignId, source.id).then(
                  (r) => setText(r.text ?? ''),
                  () => setError('Could not load that.'),
                )
              }
            >
              Read or fix
            </Button>
          ) : (
            <Button
              onClick={() => void run(() => saveLoreText(campaignId, source.id, text), onClose)}
            >
              Save
            </Button>
          ))}
        {source.status === 'failed' && (
          <Button
            variant="soft"
            onClick={() => void run(() => retryLoreSource(campaignId, source.id))}
          >
            Try again
          </Button>
        )}
        <Button variant="soft" color="red" onClick={remove.press}>
          {remove.armed ? 'Press again to delete' : 'Delete'}
        </Button>
      </Flex>
      {error && (
        <Text size="2" color="red" role="alert">
          {error}
        </Text>
      )}
    </Flex>
  );
}
