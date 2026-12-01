import { useAccount } from '../../hooks/useAccount.js';
import { isDm } from '../../lib/tableModel.js';
import { useTableStore } from '../../lib/tableStore.js';
import { BardPicker } from '../settings/BardPicker.js';
import { CampaignDetails } from '../settings/CampaignDetails.js';

/**
 * The campaign's name, description (Markdown) and storyteller. Everyone reads them; the DM edits. Roles belong to
 * each campaign: the DM here may be a player elsewhere.
 */
export function GeneralSection() {
  const account = useAccount();
  const { status } = account;
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, status?.userId ?? null);
  const campaign = status?.campaigns.find((c) => c.id === status.campaignId);
  if (!campaign) return <span className="vtt-muted">Choose a campaign first.</span>;
  return (
    <div className="vtt-sessions">
      <CampaignDetails
        campaign={campaign}
        dm={dm}
        onSaved={() => account.addCampaign('refresh', '')}
      />
      <BardPicker campaign={campaign} dm={dm} onSaved={() => account.addCampaign('refresh', '')} />
      <span className="vtt-muted">
        {dm ? 'You are the DM here.' : 'You are a player here.'} Roles belong to each campaign.
      </span>
    </div>
  );
}
