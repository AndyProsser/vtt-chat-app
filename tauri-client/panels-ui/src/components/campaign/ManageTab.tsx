import { InviteSection } from './InviteSection.js';
import { PlayerListSection } from './PlayerListSection.js';
import { WelcomeSection } from './WelcomeSection.js';
import { JoinRequestsSection } from '../settings/JoinRequestsSection.js';

/**
 * The DM's Manage tab: who is waiting to join, then how to invite people, then the welcome every new player is whispered, then the hand-over of the DM role.
 * There is no "Leave this campaign" card here: a DM cannot leave (a campaign always has one), and the hand-over card
 * says so.
 */
export function ManageTab({ campaignId }: { campaignId: string | null }) {
  return (
    <div className="vtt-sessions">
      {campaignId && <JoinRequestsSection campaignId={campaignId} />}
      <InviteSection />
      <WelcomeSection />
      <PlayerListSection />
    </div>
  );
}
