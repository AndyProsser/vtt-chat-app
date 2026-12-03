import { AlertDialog, Button, Flex } from '@radix-ui/themes';
import { useEffect, useState } from 'react';

import { useUpdate } from '../hooks/useUpdate.js';
import { useUpdateRequired } from '../hooks/useUpdateRequired.js';
import { appQuit } from '../lib/tauriBridge.js';
import { updateRequiredText } from '../lib/updateRequired.js';

/**
 * The server and this app no longer speak the same version, so nothing can work until the app is
 * updated. This blocks the main window, finds the matching build straight away, and then **asks**: nothing
 * installs or restarts until the player presses the button. It never traps anyone: Quit is always there,
 * and on the sign-in screen so is "Use another server".
 */
export function UpdateRequiredModal({ signedIn }: { signedIn: boolean }) {
  const { kind, check } = useUpdateRequired();
  const { available, busy, canInstall, error, check: lookUp, install } = useUpdate(false);
  const [dismissed, setDismissed] = useState(false);
  const fixable = kind === 'older' || kind === 'refused';

  useEffect(() => {
    if (fixable) void lookUp(true);
  }, [fixable, lookUp]);

  if (!kind || dismissed) return null;
  const installing = busy === 'installing';
  return (
    <AlertDialog.Root open>
      <AlertDialog.Content
        maxWidth="400px"
        onEscapeKeyDown={(e) => e.preventDefault()}
        aria-describedby={undefined}
      >
        <AlertDialog.Title>Update needed</AlertDialog.Title>
        <p style={{ margin: '0 0 var(--space-2)' }}>{updateRequiredText(kind, check)}</p>
        {fixable && (
          <p className="vtt-update-status" role="status" style={{ margin: 0 }}>
            {error ??
              (available
                ? `Version ${available.version} is ready.`
                : busy === 'checking'
                  ? 'Looking for the update…'
                  : 'Your server has no matching app build yet. Ask whoever runs it.')}
          </p>
        )}
        <Flex gap="3" justify="end" mt="4" wrap="wrap">
          {!signedIn && (
            <Button variant="soft" color="gray" onClick={() => setDismissed(true)}>
              Use another server
            </Button>
          )}
          <Button variant="soft" color="gray" onClick={() => void appQuit()}>
            Quit
          </Button>
          {fixable && !available && busy !== 'checking' && (
            <Button variant="soft" onClick={() => void lookUp(true)}>
              Check again
            </Button>
          )}
          {fixable && available && (
            <Button disabled={installing} onClick={() => void install()}>
              {installing ? 'Installing…' : canInstall ? 'Update now' : 'Open download page'}
            </Button>
          )}
        </Flex>
      </AlertDialog.Content>
    </AlertDialog.Root>
  );
}
