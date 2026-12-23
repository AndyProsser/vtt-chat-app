import { AlertDialog, Button, Flex } from '@radix-ui/themes';
import { useRef, useState } from 'react';

import { accountErrorMessage, setMicrophoneMuted, statusSet } from '../lib/tauriBridge.js';

/** "Connect to Voice Channel?": going Online joins voice with the microphone on. Used by the mute button and the record button. */
export function ConnectPrompt({
  open,
  onOpenChange,
  reason = 'You are Offline.',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What to say first, before "Going Online joins…". */
  reason?: string;
}) {
  const [error, setError] = useState<string>();
  const connect = useRef<HTMLButtonElement>(null);
  async function join() {
    setError(undefined);
    try {
      await statusSet('online');
      await setMicrophoneMuted(false);
      onOpenChange(false);
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Content
        maxWidth="360px"
        // The dialog would focus "Not now". The player asked to talk, so Enter connects.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          connect.current?.focus();
        }}
      >
        <AlertDialog.Title>Connect to Voice Channel?</AlertDialog.Title>
        <AlertDialog.Description size="2">
          {reason} Going Online joins the voice channel with your microphone on.
        </AlertDialog.Description>
        {error && (
          <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
            {error}
          </div>
        )}
        <Flex gap="3" justify="end" mt="4">
          <AlertDialog.Cancel>
            <Button variant="soft" color="gray">
              Not now
            </Button>
          </AlertDialog.Cancel>
          <Button ref={connect} onClick={() => void join()}>
            Connect
          </Button>
        </Flex>
      </AlertDialog.Content>
    </AlertDialog.Root>
  );
}
