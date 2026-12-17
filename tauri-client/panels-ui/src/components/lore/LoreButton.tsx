import { serverAtLeast } from '@vtt-chat-app/shared';
import { BookUp } from 'lucide-react';

import { useServerFeatures } from '../../hooks/useServerFeatures.js';
import { useVersionCheck } from '../../hooks/useVersionCheck.js';
import { panelOpen } from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

/** Opens Lore Import in its own window, like Recall. Gone on a server without AI or older than 0.9.1. */
export function LoreButton() {
  const { ai } = useServerFeatures();
  const check = useVersionCheck();
  if (!ai || !serverAtLeast(check?.serverVersion, '0.9.1')) return null;
  return (
    <ToolButton label="Lore Import" onClick={() => void panelOpen('lore').catch(console.error)}>
      <BookUp size={14} />
    </ToolButton>
  );
}
