import { Button, Callout, Flex, Heading, SegmentedControl, TextField } from '@radix-ui/themes';
import { useId, useState } from 'react';

import { ApiError } from '../../lib/api.js';
import { uploadHandout } from '../../lib/phone/phoneApi.js';
import type { HandoutItem } from '../../types/phone.js';
import { BackButton } from '../BackButton.js';

/**
 * The Game Master makes a picture or map handout from the phone's camera roll: a title and one picture, kept as a
 * draft only they see. More pictures, a caption and sharing are done on the desktop.
 */
export function NewPicture({
  campaignId,
  onDone,
  onCancel,
}: {
  campaignId: string;
  onDone: (made: HandoutItem) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'image' | 'map'>('image');
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function save() {
    if (!file || title.trim() === '') {
      setError('Give it a title and choose a picture.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      onDone(await uploadHandout(campaignId, { title: title.trim(), kind, file }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
      setBusy(false);
    }
  }

  return (
    <Flex direction="column" gap="3" className="phone-pad">
      <Flex align="center" gap="3">
        <BackButton onClick={onCancel} />
        <Heading size="5" as="h2">
          New picture
        </Heading>
      </Flex>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Flex direction="column" gap="3">
          <TextField.Root
            id={`${id}-title`}
            aria-label="Title"
            placeholder="Title"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <SegmentedControl.Root
            value={kind}
            onValueChange={(v) => setKind(v as 'image' | 'map')}
            aria-label="Kind"
          >
            <SegmentedControl.Item value="image">Picture</SegmentedControl.Item>
            <SegmentedControl.Item value="map">Map</SegmentedControl.Item>
          </SegmentedControl.Root>
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            aria-label="Choose a picture"
            onChange={(e) => setFile(e.target.files?.[0])}
          />
          {error && (
            <Callout.Root color="red" role="alert">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          )}
          <Button size="2" loading={busy} type="submit">
            Save as a draft
          </Button>
        </Flex>
      </form>
    </Flex>
  );
}
