import type { TableNotices } from '../types/tableNotices.js';

type Reason = NonNullable<TableNotices['warning']>['reason'];

/** Why the countdown is running, in the player's words. */
export const WARNING_TEXT: Record<Reason, string> = {
  'still-there': 'Still there? You have been connected for a long time.',
  'quiet-after-stop': 'Still there? Nobody has spoken since the recording stopped.',
  alone: 'Still there? You are the only one here.',
  quiet: 'Still there? Nobody has spoken for a while.',
  away: 'Still there? You have been away for a while.',
  'dm-hang-up': 'The DM is ending the night.',
};
