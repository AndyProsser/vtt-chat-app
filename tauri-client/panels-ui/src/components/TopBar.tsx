import { AudioLines, Backpack, BookMarked, FileText, ScrollText, Waypoints } from 'lucide-react';

import { useServerDown } from '../hooks/useServerDown.js';
import { useSoundActivity } from '../hooks/useSoundActivity.js';
import { pendingCount } from '../lib/joinRequests.js';
import { useJoinStore } from '../lib/joinStore.js';
import { panelOpen } from '../lib/tauriBridge.js';
import { useUnconfirmed } from '../hooks/useUnconfirmed.js';
import { useUnreadHandouts } from '../hooks/useUnreadHandouts.js';
import { useUnreadSessions } from '../hooks/useUnreadSessions.js';
import { CampaignPanel } from './campaign/CampaignPanel.js';
import { HandoutsPanel } from './HandoutsPanel.js';
import { HistoryPanel } from './HistoryPanel.js';
import { LootPanel } from './LootPanel.js';
import { PanelPopover } from './PanelPopover.js';
import { CampaignSwitcher } from './CampaignSwitcher.js';
import { RecordingIndicator } from './RecordingIndicator.js';
import { ServerFeature } from './ServerFeature.js';
import { SettingsButton } from './SettingsButton.js';
import { ToolButton } from './ToolButton.js';

interface Props {
  dm: boolean;
  /** The DM's effects drawer. */
  effectsOpen: boolean;
  onToggleEffects: () => void;
}

/** Record state and timer on the left; on the right, the table tools as icon buttons and a burger menu for the rest. */
export function TopBar({ dm, effectsOpen, onToggleEffects }: Props) {
  const toConfirm = useUnconfirmed(dm);
  const unreadSessions = useUnreadSessions();
  const unreadHandouts = useUnreadHandouts();
  const waiting = useJoinStore((s) => (dm ? pendingCount(s.inbox) : 0));
  // What is sounding on the deck, shown while the drawer is closed (open, each type's own button says so).
  const playing = useSoundActivity().total;
  // Everything but Settings needs the server, so the buttons wait for it rather than open screens that cannot fill.
  const down = useServerDown();
  return (
    <header className="vtt-top">
      <CampaignSwitcher />
      <ServerFeature need="recording">
        <RecordingIndicator dm={dm} />
      </ServerFeature>
      <span className="vtt-spacer" />
      {dm && (
        <ToolButton
          label={
            playing > 0
              ? `Sound effects and voices: ${playing} playing`
              : 'Sound effects and voices'
          }
          pressed={effectsOpen}
          disabled={down}
          badge={effectsOpen ? 0 : playing}
          onClick={onToggleEffects}
        >
          <AudioLines size={15} />
        </ToolButton>
      )}
      <PanelPopover
        panel="handouts"
        title="Handouts"
        width={520}
        trigger={
          <ToolButton
            label={unreadHandouts > 0 ? `Handouts: ${unreadHandouts} unread` : 'Handouts'}
            badge={unreadHandouts}
            disabled={down}
          >
            <FileText size={15} />
          </ToolButton>
        }
      >
        <HandoutsPanel embedded />
      </PanelPopover>
      <PanelPopover
        panel="inventory"
        title="Party inventory"
        width={520}
        trigger={
          <ToolButton
            label={
              toConfirm > 0
                ? `Party inventory: ${toConfirm} not claimed on your sheet yet`
                : 'Party inventory'
            }
            badge={toConfirm}
            disabled={down}
          >
            <Backpack size={15} />
          </ToolButton>
        }
      >
        <LootPanel embedded />
      </PanelPopover>
      <PanelPopover
        panel="history"
        title="Session history"
        width={640}
        trigger={
          <ToolButton
            label={
              unreadSessions > 0 ? `Session history: ${unreadSessions} unread` : 'Session history'
            }
            badge={unreadSessions}
            disabled={down}
          >
            <ScrollText size={15} />
          </ToolButton>
        }
      >
        <HistoryPanel embedded />
      </PanelPopover>
      <PanelPopover
        panel="campaign"
        title="Campaign"
        width={640}
        trigger={
          <ToolButton
            label={
              waiting > 0
                ? `Campaign (${waiting} join request${waiting === 1 ? '' : 's'})`
                : 'Campaign'
            }
            className="vtt-cog"
            disabled={down}
          >
            <BookMarked size={15} />
            {waiting > 0 && <span className="vtt-cog-dot" aria-hidden />}
          </ToolButton>
        }
      >
        <CampaignPanel embedded />
      </PanelPopover>
      {dm && (
        <ToolButton
          label="Memory map"
          disabled={down}
          onClick={() => void panelOpen('map').catch(console.error)}
        >
          <Waypoints size={15} />
        </ToolButton>
      )}
      <SettingsButton />
    </header>
  );
}
