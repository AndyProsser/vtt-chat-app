import { Button } from '@radix-ui/themes';
import { useEffect } from 'react';

import { useUpdate } from '../hooks/useUpdate.js';
import { useUpdateRequired } from '../hooks/useUpdateRequired.js';
import { accountSignOut, appQuit } from '../lib/tauriBridge.js';
import { updateRequiredText } from '../lib/updateRequired.js';

/**
 * The server and this app no longer speak the same version, so nothing can work until the app is
 * updated. This **fills the window** and cannot be dismissed (no Escape, no close button, nothing behind it can be
 * reached), finds the matching build straight away, and then **asks**: nothing installs or restarts until the
 * player presses the button. It never traps anyone for good: **Change server** signs out and forgets the server so another
 * can be chosen, and Quit is always there.
 */
export function UpdateRequiredModal() {
  const { kind, check, reset } = useUpdateRequired();
  const { available, busy, canInstall, error, check: lookUp, install } = useUpdate(false);
  const fixable = kind === 'older' || kind === 'refused';

  useEffect(() => {
    if (fixable) void lookUp(true);
  }, [fixable, lookUp]);

  if (!kind) return null;
  const installing = busy === 'installing';
  return (
    <div
      className="vtt-block"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="vtt-block-title"
    >
      <div className="vtt-block-card">
        <h2 id="vtt-block-title">Update needed</h2>
        <p>{updateRequiredText(kind, check)}</p>
        {fixable && (
          <p className="vtt-update-status" role="status">
            {error ??
              (available
                ? `Version ${available.version} is ready.`
                : busy === 'checking'
                  ? 'Looking for the update…'
                  : 'Your server has no matching app build yet. Ask whoever runs it.')}
          </p>
        )}
        <div className="vtt-block-actions">
          <Button
            variant="soft"
            color="gray"
            onClick={() =>
              // Sign out and forget the server, so the sign-in screen asks for another one.
              void accountSignOut(true).then(reset, console.error)
            }
          >
            Change server
          </Button>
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
        </div>
      </div>
    </div>
  );
}
