import { AudioLines, Backpack, BookMarked, FileText, ScrollText } from 'lucide-react';

import { useSoundActivity } from '../hooks/useSoundActivity.js';
import { pendingCount } from '../lib/joinRequests.js';
import { useJoinStore } from '../lib/joinStore.js';
import { useUnconfirmed } from '../hooks/useUnconfirmed.js';
import { panelOpen } from '../lib/tauriBridge.js';
import { CampaignSwitcher } from './CampaignSwitcher.js';
import { GroupsMenu } from './GroupsMenu.js';
import { RecordingIndicator } from './RecordingIndicator.js';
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
  const waiting = useJoinStore((s) => (dm ? pendingCount(s.inbox) : 0));
  // What is sounding on the deck, shown while the drawer is closed (open, each type's own button says so).
  const playing = useSoundActivity().total;
  return (
    <header className="vtt-top">
      <CampaignSwitcher />
      <RecordingIndicator dm={dm} />
      <span className="vtt-spacer" />
      {dm && <GroupsMenu />}
      {dm && (
        <ToolButton
          label={
            playing > 0
              ? `Sound effects and voices: ${playing} playing`
              : 'Sound effects and voices'
          }
          pressed={effectsOpen}
          {...(!effectsOpen && playing > 0 ? { text: String(playing) } : {})}
          onClick={onToggleEffects}
        >
          <AudioLines size={15} />
        </ToolButton>
      )}
      <ToolButton label="Handouts" onClick={() => void panelOpen('handouts')}>
        <FileText size={15} />
      </ToolButton>
      <ToolButton
        label={
          toConfirm > 0
            ? `Party inventory: ${toConfirm} not added to your sheet yet`
            : 'Party inventory'
        }
        {...(toConfirm > 0 ? { text: String(toConfirm) } : {})}
        onClick={() => void panelOpen('inventory')}
      >
        <Backpack size={15} />
      </ToolButton>
      <ToolButton label="Session history" onClick={() => void panelOpen('history')}>
        <ScrollText size={15} />
      </ToolButton>
      <ToolButton
        label={
          waiting > 0 ? `Campaign (${waiting} join request${waiting === 1 ? '' : 's'})` : 'Campaign'
        }
        className="vtt-cog"
        onClick={() => void panelOpen('campaign')}
      >
        <BookMarked size={15} />
        {waiting > 0 && <span className="vtt-cog-dot" aria-hidden />}
      </ToolButton>
      <SettingsButton />
    </header>
  );
}
