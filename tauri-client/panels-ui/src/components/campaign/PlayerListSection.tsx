import { Crown } from 'lucide-react';
import { useState } from 'react';

import { useAccount } from '../../hooks/useAccount.js';
import { otherPlayers } from '../../lib/invites.js';
import { useTableStore } from '../../lib/tableStore.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import { MemberAvatar } from '../MemberAvatar.js';
import { ToolButton } from '../ToolButton.js';

/** The players in this campaign, with the DM handover: the DM and a chosen player swap places (DM only). */
export function PlayerListSection() {
  const account = useAccount();
  const members = useTableStore((s) => s.members);
  const recording = useTableStore((s) => s.recording !== null);
  const selfId = account.status?.userId ?? null;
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
        <b>Hand over the DM role</b>
        <span className="vtt-muted">
          {recording
            ? 'A recording is running. Stop it before handing over the DM role.'
            : 'You and the player swap places; you become a player.'}
        </span>
        <span className="vtt-muted">
          A campaign always has a DM, so you cannot leave this one until you have handed the role
          over.
        </span>
        {otherPlayers(members, selfId).length === 0 && (
          <span className="vtt-muted">No other players yet.</span>
        )}
        {otherPlayers(members, selfId).map((m) => {
          const label = m.character?.name ?? m.displayName;
          return (
            <div key={m.userId} className="vtt-groups-row">
              <span className="vtt-member-line">
                <MemberAvatar member={m} />
                {label}
              </span>
              {confirm === m.userId ? (
                <span className="vtt-form-row">
                  <ToolButton
                    label={`Yes, make ${label} the DM`}
                    danger
                    onClick={() =>
                      void run(async () => {
                        await campaignApi('POST', 'dm-swap', { newDmUserId: m.userId });
                        setConfirm(undefined);
                        await account.addCampaign('refresh', '');
                      })
                    }
                  >
                    <Crown size={14} />
                  </ToolButton>
                  <ToolButton label="Cancel" onClick={() => setConfirm(undefined)}>
                    ×
                  </ToolButton>
                </span>
              ) : (
                <ToolButton
                  label={`Make ${label} the DM…`}
                  disabled={recording}
                  onClick={() => setConfirm(m.userId)}
                >
                  <Crown size={14} />
                </ToolButton>
              )}
            </div>
          );
        })}
      </section>
    </>
  );
}
