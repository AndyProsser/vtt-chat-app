import { useState } from 'react';

import { useUpdate } from '../hooks/useUpdate.js';
import { useUpdateRequired } from '../hooks/useUpdateRequired.js';
import { updateMessage } from '../lib/updateInfo.js';
import { UpdateNotes } from './UpdateNotes.js';

/**
 * A quiet strip when a newer client is available. Nothing installs, or restarts, until it is clicked. It stays out of the
 * way while the "Update needed" screen is up, which already offers the same update (one notice, not two).
 */
export function UpdateBanner() {
  const { available, busy, canInstall, error, install } = useUpdate(true);
  const [dismissed, setDismissed] = useState<string>();
  const { kind: mustUpdate } = useUpdateRequired();
  if (mustUpdate || !available || dismissed === available.version) return null;
  return (
    <div className="vtt-update" role="status">
      <span>
        {error ?? updateMessage(available)} {!error && <UpdateNotes info={available} />}
      </span>
      <button
        type="button"
        className="vtt-pill"
        disabled={busy === 'installing'}
        onClick={() => void install()}
      >
        {busy === 'installing'
          ? 'Installing…'
          : canInstall
            ? 'Restart to update'
            : 'Download update'}
      </button>
      <button type="button" className="vtt-pill" onClick={() => setDismissed(available.version)}>
        Later
      </button>
    </div>
  );
}
