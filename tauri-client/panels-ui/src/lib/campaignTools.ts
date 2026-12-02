import { Compass, KeyRound, Plus, UserPlus, type LucideIcon } from 'lucide-react';

export type CampaignTool = 'invite' | 'new' | 'find' | 'code';

export const CREATION_CLOSED_REASON = 'only this server’s admin can create campaigns';

export interface CampaignToolEntry {
  id: CampaignTool;
  label: string;
  icon: LucideIcon;
  show: boolean;
  disabled: boolean;
}

/**
 * The buttons at the top of the campaign switcher. **New campaign** is disabled, with the reason in its label, when
 * the server reports this account may not create one (`canCreateCampaign: false`); a server that does not say
 * leaves it enabled, and still refuses after submit in plain words.
 */
export function campaignTools(input: {
  isDm: boolean;
  canCreate: boolean | undefined;
}): CampaignToolEntry[] {
  const refused = input.canCreate === false;
  return [
    { id: 'invite', label: 'Invite players', icon: UserPlus, show: input.isDm, disabled: false },
    {
      id: 'new',
      label: refused ? `New campaign: ${CREATION_CLOSED_REASON}` : 'New campaign',
      icon: Plus,
      show: true,
      disabled: refused,
    },
    { id: 'find', label: 'Find a table', icon: Compass, show: true, disabled: false },
    { id: 'code', label: 'Enter an invite code', icon: KeyRound, show: true, disabled: false },
  ];
}
