import { Callout, Flex, Heading, Text, TextArea, TextField } from '@radix-ui/themes';
import { WELCOME_NOTE_MAX } from '@vtt-chat-app/shared';
import { useEffect, useState } from 'react';

import { useLoad } from '../../hooks/useLoad.js';
import { ApiError } from '../../lib/api.js';
import {
  deleteHandout,
  makeWelcomeHandout,
  saveWelcomeNote,
  sendWelcomeAgain,
  welcome,
} from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import { IconTool } from './IconTool.js';
import { MarkdownField } from './MarkdownField.js';

const plural = (n: number) => `${n} player${n === 1 ? '' : 's'}`;

/**
 * The DM's welcome (protocol 7): the note every new player is whispered, and the handout its card opens. Saving the
 * note the first time sends it to everyone already at the table; later players get it as they join; edits send nothing,
 * and "Send again" is the one deliberate repeat. The note is plain text, as chat is; the handout is Markdown.
 */
export function WelcomeScreen({ campaignId }: { campaignId: string }) {
  const handoutsRev = usePhoneStore((s) => s.handoutsRev);
  const [looks, setLooks] = useState(0);
  const { data, error: loadError } = useLoad(
    () => welcome(campaignId),
    `${campaignId}:${handoutsRev}:${looks}`,
  );
  const [note, setNote] = useState<string>();
  const [writing, setWriting] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => setNote(undefined), [campaignId]);

  if (!data) {
    return (
      <Flex direction="column" gap="3" className="phone-pad">
        {loadError ? (
          <Callout.Root color="red">
            <Callout.Text>{loadError}</Callout.Text>
          </Callout.Root>
        ) : null}
      </Flex>
    );
  }
  const current = note ?? data.note;
  const firstSave = data.note === '';
  const changed = current.trim() !== data.note;

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setError(undefined);
    try {
      await call();
      after?.();
      setLooks((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Flex direction="column" gap="3" className="phone-pad">
      <Heading size="5" as="h2">
        Welcome
      </Heading>
      <Text size="2" color="gray">
        Each new player gets this as a private whisper from you, with the handout below as a card.
        Editing it sends nothing.
      </Text>
      {error && (
        <Callout.Root color="red" role="alert">
          <Callout.Text>{error}</Callout.Text>
        </Callout.Root>
      )}
      <TextArea
        aria-label="The welcome note"
        size="3"
        rows={4}
        resize="vertical"
        maxLength={WELCOME_NOTE_MAX}
        placeholder="A few words for someone joining the table…"
        value={current}
        onChange={(e) => setNote(e.target.value)}
      />
      {firstSave && (
        <Text size="2" color="gray">
          {data.players === 0
            ? 'Nobody has joined yet: each player is welcomed as they join.'
            : `${plural(data.players)} will receive it when you save.`}{' '}
          Nothing is sent while the note is empty.
        </Text>
      )}
      <Flex gap="2" wrap="wrap">
        <IconTool
          label={firstSave ? 'Save and send' : 'Save the note'}
          icon="check"
          text={firstSave ? 'Save and send' : 'Save'}
          disabled={busy || current.trim() === '' || !changed}
          onClick={() =>
            void run(
              () => saveWelcomeNote(campaignId, current.trim()),
              () => setNote(undefined),
            )
          }
        />
        {!firstSave && (
          <IconTool
            label="Send again to everyone"
            icon="send"
            text="Send again"
            disabled={busy}
            onClick={() => void run(() => sendWelcomeAgain(campaignId))}
          />
        )}
      </Flex>
      {!firstSave && (
        <Text size="2" color="gray">
          Sent to {data.sentTo} of {plural(data.players)}
        </Text>
      )}

      <Heading size="3" as="h3">
        The welcome handout
      </Heading>
      {data.handout ? (
        <Flex align="center" justify="between" gap="3">
          <Text>{data.handout.title}</Text>
          <IconTool
            label="Delete the welcome handout"
            icon="trash"
            danger
            onClick={() => setConfirming(true)}
          />
        </Flex>
      ) : (
        !writing && (
          <Flex align="center" justify="between" gap="3">
            <Text size="2" color="gray">
              Optional: a note every player keeps pinned.
            </Text>
            <IconTool
              label="Write the welcome handout"
              icon="plus"
              onClick={() => setWriting(true)}
            />
          </Flex>
        )
      )}
      {confirming && data.handout && (
        <Callout.Root color="amber" role="alert">
          <Callout.Text>
            Delete the welcome handout? Cards already whispered will say it is no longer available.
            You can write a new one, and it is sent to everyone.
          </Callout.Text>
          <Flex gap="2" mt="2">
            <IconTool
              label="Yes, delete it"
              icon="trash"
              danger
              text="Delete"
              onClick={() =>
                void run(
                  () => deleteHandout(campaignId, data.handout?.id ?? ''),
                  () => setConfirming(false),
                )
              }
            />
            <IconTool label="Keep it" icon="x" text="Keep" onClick={() => setConfirming(false)} />
          </Flex>
        </Callout.Root>
      )}
      {writing && !data.handout && (
        <Flex direction="column" gap="2">
          <TextField.Root
            size="3"
            aria-label="Handout title"
            placeholder="Title"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <MarkdownField
            id="welcome-handout-text"
            label="Handout text"
            value={text}
            onChange={setText}
            max={20_000}
            rows={8}
            placeholder="What every player should know"
            rich
          />
          <Flex gap="2">
            <IconTool
              label="Make the welcome handout"
              icon="check"
              text="Make it"
              disabled={busy || title.trim() === '' || text.trim() === ''}
              onClick={() =>
                void run(
                  () => makeWelcomeHandout(campaignId, title.trim(), text),
                  () => {
                    setWriting(false);
                    setTitle('');
                    setText('');
                  },
                )
              }
            />
            <IconTool label="Cancel" icon="x" onClick={() => setWriting(false)} />
          </Flex>
        </Flex>
      )}
    </Flex>
  );
}
