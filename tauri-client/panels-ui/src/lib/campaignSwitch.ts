import { usePanelHost } from './panelHost.js';
import { useLiveKitStore } from './store.js';
import { accountStatus, panelCloseAll, setMicrophoneMuted, voiceConnect } from './tauriBridge.js';

/** What switching needs from the outside world; the real ones are below, tests pass their own. */
export interface SwitchDeps {
  isOnline: () => boolean;
  currentCampaign: () => Promise<string | null>;
  closeAllPanels: () => Promise<void>;
  muteMic: () => Promise<void>;
  joinVoice: () => Promise<void>;
}

const realDeps: SwitchDeps = {
  isOnline: () => useLiveKitStore.getState().connected,
  currentCampaign: async () => (await accountStatus()).campaignId,
  closeAllPanels: async () => {
    usePanelHost.getState().setOpen(null);
    usePanelHost.getState().setHandout(null);
    await panelCloseAll();
  },
  muteMic: () => setMicrophoneMuted(true),
  joinVoice: voiceConnect,
};

/**
 * Runs an action that may move this person to another campaign (choose one, join with a code, create one) and
 * tidies up if it did: every open panel is closed (each shows one campaign's data), and if the person was in voice
 * they are put into the new campaign's room **with the microphone muted**, so nobody is heard by a table they have
 * not looked at yet. If the action did not switch (it failed, or they chose the campaign they were already in),
 * nothing is touched. Returns whether it switched.
 */
export async function switchCampaign(
  action: () => Promise<unknown>,
  deps: SwitchDeps = realDeps,
): Promise<boolean> {
  const before = await deps.currentCampaign();
  const wasOnline = deps.isOnline();
  await action();
  const after = await deps.currentCampaign();
  if (after === before) return false;
  await deps.closeAllPanels();
  if (wasOnline && after !== null) {
    await deps.muteMic();
    await deps.joinVoice();
  }
  return true;
}
