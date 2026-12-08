import { AlertDialog, Button, Flex } from '@radix-ui/themes';
import { PhoneOff } from 'lucide-react';
import { useState } from 'react';

import { tableHangUpAll } from '../lib/tauriBridge.js';
import { useTableStore } from '../lib/tableStore.js';
import { ToolButton } from './ToolButton.js';

const hangUp = () => void tableHangUpAll(false).catch(console.error);

/**
 * The DM's "Hang up everyone": everyone in voice gets a minute to press Stay, then goes offline. With a recording
 * open it asks first, because it also stops the recording.
 */
export function HangUpAllButton() {
  const recording = useTableStore((s) => s.recording !== null);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <ToolButton label="Hang up everyone" onClick={() => (recording ? setAsking(true) : hangUp())}>
        <PhoneOff size={14} />
      </ToolButton>
      <AlertDialog.Root open={asking} onOpenChange={setAsking}>
        <AlertDialog.Content maxWidth="360px">
          <AlertDialog.Title>Stop recording and hang up everyone?</AlertDialog.Title>
          <AlertDialog.Description size="2">
            The recording stops now. Everyone in voice then has a minute to stay before going
            offline.
          </AlertDialog.Description>
          <Flex gap="3" mt="4" justify="end">
            <AlertDialog.Cancel>
              <Button variant="soft" color="gray">
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action>
              <Button color="red" onClick={hangUp}>
                Stop and hang up
              </Button>
            </AlertDialog.Action>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </>
  );
}
