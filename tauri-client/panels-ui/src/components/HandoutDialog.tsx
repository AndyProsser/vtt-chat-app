import { Dialog } from '@radix-ui/themes';
import { ExternalLink } from 'lucide-react';

import { usePanelHost } from '../lib/panelHost.js';
import { handoutViewOpen } from '../lib/tauriBridge.js';
import { HandoutViewer } from './HandoutViewer.js';
import { ToolButton } from './ToolButton.js';

/** One handout, large, over the main window; the button at its top right moves it into a window of its own. */
export function HandoutDialog() {
  const id = usePanelHost((s) => s.handoutId);
  const setHandout = usePanelHost((s) => s.setHandout);
  return (
    <Dialog.Root open={id !== null} onOpenChange={(o) => !o && setHandout(null)}>
      <Dialog.Content size="1" maxWidth="560px" className="vtt-handout-dialog">
        <div className="vtt-pop-head vtt-dialog-head">
          <Dialog.Title className="vtt-head vtt-panel-title">Handout</Dialog.Title>
          <ToolButton
            label="Pop out into its own window"
            onClick={() => {
              if (id) void handoutViewOpen(id).catch(console.error);
              setHandout(null);
            }}
          >
            <ExternalLink size={14} />
          </ToolButton>
        </div>
        {id && <HandoutViewer id={id} embedded />}
      </Dialog.Content>
    </Dialog.Root>
  );
}
