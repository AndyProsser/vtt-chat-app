import { Popover } from '@radix-ui/themes';
import { ExternalLink } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';

import { type HostedPanel, showPanel, usePanelHost } from '../lib/panelHost.js';
import { panelOpen } from '../lib/tauriBridge.js';
import { ToolButton } from './ToolButton.js';

/**
 * A screen dropped down from its button, like Settings, with a pop-out button at its top right that moves it
 * into a window of its own. Nothing is drawn while it is closed. If the person always pops screens out, the
 * button opens the window straight away instead (see `showPanel`).
 */
export function PanelPopover({
  panel,
  title,
  width,
  trigger,
  children,
}: {
  panel: HostedPanel;
  title: string;
  /** Roughly the size its window opens at (px); never wider than the main window. */
  width: number;
  trigger: ReactElement;
  children: ReactNode;
}) {
  const open = usePanelHost((s) => s.open === panel);
  const setOpen = usePanelHost((s) => s.setOpen);
  return (
    <Popover.Root open={open} onOpenChange={(next) => (next ? showPanel(panel) : setOpen(null))}>
      <Popover.Trigger>{trigger}</Popover.Trigger>
      <Popover.Content
        size="1"
        align="end"
        className="vtt-panel-pop"
        style={{ width: `min(${width}px, calc(100vw - 16px))` }}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="vtt-pop-head">
          <b>{title}</b>
          <ToolButton
            label="Pop out into its own window"
            onClick={() => {
              setOpen(null);
              void panelOpen(panel).catch(console.error);
            }}
          >
            <ExternalLink size={14} />
          </ToolButton>
        </div>
        <div className="vtt-settings vtt-panel-pad">{children}</div>
      </Popover.Content>
    </Popover.Root>
  );
}
