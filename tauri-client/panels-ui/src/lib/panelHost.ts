import { create } from 'zustand';

import { readAlwaysPopout } from './popoutPref.js';
import { handoutViewOpen, panelOpen } from './tauriBridge.js';

/** The screens that drop down from the top bar (or the sound drawer) and can be popped out into a window. */
export type HostedPanel = 'handouts' | 'inventory' | 'history' | 'campaign' | 'soundboard';

interface PanelHost {
  /** Which drop-down is open now. */
  open: HostedPanel | null;
  /** The handout shown large over the main window. */
  handoutId: string | null;
  /** The DM's sound drawer in the main window (the top bar's button, and `/sounds`). */
  effectsOpen: boolean;
  setEffectsOpen: (open: boolean) => void;
  setOpen: (panel: HostedPanel | null) => void;
  setHandout: (id: string | null) => void;
}

export const usePanelHost = create<PanelHost>((set) => ({
  open: null,
  handoutId: null,
  effectsOpen: false,
  setEffectsOpen: (effectsOpen) => set({ effectsOpen }),
  setOpen: (open) => set({ open }),
  setHandout: (handoutId) => set({ handoutId }),
}));

/** Opens a screen where the person wants it: dropped down here, or in its own window if they always pop out. */
export function showPanel(panel: HostedPanel): void {
  if (readAlwaysPopout()) void panelOpen(panel).catch(console.error);
  else usePanelHost.getState().setOpen(panel);
}

/** Opens one handout large: over this window, or in its own window if they always pop out. */
export function showHandout(id: string): void {
  if (readAlwaysPopout()) void handoutViewOpen(id).catch(console.error);
  else usePanelHost.getState().setHandout(id);
}
