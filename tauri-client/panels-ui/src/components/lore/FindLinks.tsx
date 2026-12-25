import { Button } from '@radix-ui/themes';
import { serverAtLeast, type LoreLinkRun } from '@vtt-chat-app/shared';

import { useLoreLinks } from '../../hooks/useLoreLinks.js';
import { useVersionCheck } from '../../hooks/useVersionCheck.js';

function words(run: LoreLinkRun): string {
  if (run.status === 'failed') return 'Could not finish. Try again.';
  if (run.status !== 'done')
    return run.total > 0 ? `Looking… ${run.done} of ${run.total}` : 'Looking…';
  if (run.added === 0) return 'No new links';
  return `Added ${run.added} ${run.added === 1 ? 'link' : 'links'}`;
}

function Finder() {
  const { run, going, start, error } = useLoreLinks();
  return (
    <>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      <Button variant="soft" disabled={going} onClick={() => void start()}>
        Find links
      </Button>
      {run && <span className="vtt-muted">{words(run)}</span>}
    </>
  );
}

/** Lore Import's "Find links" (0.9.6): how the entries are connected, read from the sources. */
export function FindLinks() {
  const check = useVersionCheck();
  return serverAtLeast(check?.serverVersion, '0.9.6') ? <Finder /> : null;
}
