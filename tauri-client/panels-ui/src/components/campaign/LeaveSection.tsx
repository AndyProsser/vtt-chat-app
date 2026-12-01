import { LogOut } from 'lucide-react';
import { useState } from 'react';

import { useAccount } from '../../hooks/useAccount.js';
import { isDm } from '../../lib/tableModel.js';
import { useTableStore } from '../../lib/tableStore.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

/** Leave this campaign (players; the DM must hand over first, because a campaign always has one). */
export function LeaveSection() {
  const account = useAccount();
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, account.status?.userId ?? null);
  const [confirm, setConfirm] = useState<string>();
  const [error, setError] = useState<string>();

  async function run(call: () => Promise<unknown>) {
    try {
      setError(undefined);
      await call();
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }

  return (
    <>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      <section className="vtt-session">
        <div className="vtt-session-head">
          <b>Leave this campaign</b>
          {confirm === 'leave' ? (
            <span className="vtt-form-row">
              <ToolButton
                label="Yes, leave"
                danger
                onClick={() =>
                  void run(async () => {
                    await campaignApi('POST', 'leave', {});
                    await account.addCampaign('refresh', '');
                  })
                }
              >
                <LogOut size={14} />
              </ToolButton>
              <ToolButton label="Cancel" onClick={() => setConfirm(undefined)}>
                ×
              </ToolButton>
            </span>
          ) : (
            <ToolButton
              label={dm ? 'Hand over the DM role before you can leave' : 'Leave this campaign…'}
              danger
              disabled={dm}
              onClick={() => setConfirm('leave')}
            >
              <LogOut size={14} />
            </ToolButton>
          )}
        </div>
        <span className="vtt-muted">
          {dm
            ? 'The DM cannot leave until another player has been made the DM (above): a campaign always has one.'
            : 'Your characters and history here stay with the campaign.'}
        </span>
      </section>
    </>
  );
}
