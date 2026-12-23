import { Waypoints } from 'lucide-react';

import { panelOpen } from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

/** Opens the memory map in its own window, like Recall. */
export function MapButton() {
  return (
    <ToolButton label="Memory map" onClick={() => void panelOpen('map').catch(console.error)}>
      <Waypoints size={14} />
    </ToolButton>
  );
}
