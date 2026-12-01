import { Popover } from '@radix-ui/themes';
import { ExternalLink } from 'lucide-react';
import { type ReactElement, type ReactNode, useState } from 'react';

import { type HostedPanel, showPanel, usePanelHost } from '../lib/panelHost.js';
import { panelOpen } from '../lib/tauriBridge.js';
import { HeaderSlot } from './HeaderActions.js';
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
  below = '.vtt-top',
  children,
}: {
  panel: HostedPanel;
  title: string;
  /** Roughly the size its window opens at (px); never wider than the main window. */
  width: number;
  trigger: ReactElement;
  /** The bar the drop-down opens just under (so its own button stays clickable to close it). */
  below?: string;
  children: ReactNode;
}) {
  const open = usePanelHost((s) => s.open === panel);
  const setOpen = usePanelHost((s) => s.setOpen);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        // Every drop-down sits hard right, just under `below` (see .vtt-panel-pop in main.css).
        const bar = document.querySelector(below)?.getBoundingClientRect().bottom;
        if (next && bar)
          document.documentElement.style.setProperty('--vtt-pop-top', `${bar + 4}px`);
        if (next) showPanel(panel);
        else setOpen(null);
      }}
    >
      <Popover.Trigger>{trigger}</Popover.Trigger>
      <Popover.Content
        size="1"
        align="end"
        className="vtt-panel-pop"
        style={{ width: `min(${width}px, calc(100vw - 16px))` }}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="vtt-pop-head">
          <h2 className="vtt-head vtt-panel-title">{title}</h2>
          <span className="vtt-pop-actions">
            <span ref={setSlot} className="vtt-pop-slot" />
            <ToolButton
              label="Pop out into its own window"
              onClick={() => {
                setOpen(null);
                void panelOpen(panel).catch(console.error);
              }}
            >
              <ExternalLink size={14} />
            </ToolButton>
          </span>
        </div>
        <div className="vtt-settings vtt-panel-pad">
          <HeaderSlot.Provider value={slot}>{children}</HeaderSlot.Provider>
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}
