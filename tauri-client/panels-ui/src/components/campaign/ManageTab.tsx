import { InviteSection } from './InviteSection.js';
import { PlayerListSection } from './PlayerListSection.js';
import { JoinRequestsSection } from '../settings/JoinRequestsSection.js';

/**
 * The Game Master's Manage tab: who is waiting to join, then how to invite people, then the hand-over of the DM role.
 * There is no "Leave this campaign" card here: a DM cannot leave (a campaign always has one), and the hand-over card
 * says so.
 */
export function ManageTab({ campaignId }: { campaignId: string | null }) {
  return (
    <div className="vtt-sessions">
      {campaignId && <JoinRequestsSection campaignId={campaignId} />}
      <InviteSection />
      <PlayerListSection />
    </div>
  );
}
