import { Button } from '@radix-ui/themes';
import type { LoreOverview } from '@vtt-chat-app/shared';

import { buildRunning, canBuild } from '../../lib/loreSources.js';

export function BuildButton({
  overview,
  onBuild,
}: {
  overview: LoreOverview;
  onBuild: () => void;
}) {
  const { build } = overview;
  if (buildRunning(overview))
    return (
      <span className="vtt-muted" role="status">
        {build?.status === 'running' && build.total > 0
          ? `Reading ${build.done} of ${build.total}`
          : 'Waiting to start…'}
      </span>
    );
  return (
    <>
      {build?.status === 'failed' && (
        <span className="vtt-muted">The last build did not finish. You can try it again.</span>
      )}
      <div className="vtt-form-row">
        <Button size="1" disabled={!canBuild(overview)} onClick={onBuild}>
          Build
        </Button>
      </div>
    </>
  );
}
