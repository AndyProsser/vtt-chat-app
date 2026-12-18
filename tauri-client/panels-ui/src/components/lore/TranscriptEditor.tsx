import { Button, Dialog, TextArea } from '@radix-ui/themes';
import { Pencil } from 'lucide-react';
import { useState } from 'react';

import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

/** A narration's transcript, to read and correct before a Build: Whisper does not know the DM's names. */
export function TranscriptEditor({
  sourceId,
  title,
  onSaved,
}: {
  sourceId: string;
  title: string;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  async function show() {
    setText(null);
    setError(undefined);
    setOpen(true);
    try {
      const found = await campaignApi<{ text: string | null }>('GET', `lore/sources/${sourceId}`);
      setText(found.text ?? '');
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }

  async function save() {
    setError(undefined);
    try {
      await campaignApi('PATCH', `lore/sources/${sourceId}`, { text });
      setOpen(false);
      onSaved();
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }

  return (
    <>
      <ToolButton label={`Read or correct ${title}`} onClick={() => void show()}>
        <Pencil size={13} />
      </ToolButton>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Content size="2" maxWidth="560px">
          <Dialog.Title size="3">{title}</Dialog.Title>
          <Dialog.Description size="1" color="gray">
            What was heard. Fix any names it got wrong before you transmute.
          </Dialog.Description>
          {text !== null && (
            <TextArea
              size="1"
              aria-label="Transcript"
              value={text}
              rows={16}
              mt="3"
              onChange={(e) => setText(e.target.value)}
            />
          )}
          {error && (
            <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
              {error}
            </div>
          )}
          <div className="vtt-form-row vtt-lore-close">
            <Button
              size="1"
              disabled={text === null || text.trim() === ''}
              onClick={() => void save()}
            >
              Save
            </Button>
            <Dialog.Close>
              <Button size="1" variant="soft" color="gray">
                Cancel
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Root>
    </>
  );
}
