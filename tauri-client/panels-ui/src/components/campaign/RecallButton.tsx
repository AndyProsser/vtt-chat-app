import { Brain } from 'lucide-react';

import { useRecallState } from '../../hooks/useRecallState.js';
import { panelOpen } from '../../lib/tauriBridge.js';
import { ServerFeature } from '../ServerFeature.js';
import { ToolButton } from '../ToolButton.js';

/** Opens Recall from the Campaign screen's header, while the table offers it. */
export function RecallButton() {
  const state = useRecallState();
  if (state !== 'ready' && state !== 'learning') return null;
  return (
    <ServerFeature need="ai">
      <ToolButton label="Recall" onClick={() => void panelOpen('recall').catch(console.error)}>
        <Brain size={14} />
      </ToolButton>
    </ServerFeature>
  );
}
