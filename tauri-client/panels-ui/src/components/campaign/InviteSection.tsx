import { Button } from '@radix-ui/themes';
import { Copy, RotateCcw, UserPlus } from 'lucide-react';
import { useState } from 'react';

import { useAccount } from '../../hooks/useAccount.js';
import { inviteLink, inviteMessage } from '../../lib/invites.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

/**
 * Invite people to the current campaign (DM only; the caller decides who sees this). One link works for the
 * whole group until it expires, and the DM can stop every link still in use.
 */
export function InviteSection() {
  const { status } = useAccount();
  const campaign = status?.campaigns.find((c) => c.id === status.campaignId);
  const [link, setLink] = useState<string>();
  const [note, setNote] = useState<string>();
  const [copied, setCopied] = useState(false);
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

  if (!campaign) return null;
  return (
    <>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      <section className="vtt-session">
        <div className="vtt-session-head">
          <b>Invite someone</b>
          <ToolButton
            label="Make an invite link (works for the whole group until it expires)"
            onClick={() =>
              void run(async () => {
                const r = await campaignApi<{ code: string }>('POST', 'invites', {});
                setNote(undefined);
                setLink(inviteLink(status?.server ?? '', r.code));
              })
            }
          >
            <UserPlus size={14} />
          </ToolButton>
        </div>
        <span className="vtt-muted">
          One link works for the whole group until it expires. Paste it into your group chat.
        </span>
        {note && <span className="vtt-muted">{note}</span>}
        {link && (
          <>
            <div className="vtt-form-row">
              <code className="vtt-code">{link}</code>
              <ToolButton
                label="Copy just the link"
                onClick={() => void navigator.clipboard?.writeText(link)}
              >
                <Copy size={14} />
              </ToolButton>
            </div>
            <div className="vtt-form-row">
              <Button
                size="1"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    inviteMessage({
                      campaignName: campaign.name,
                      dmName: status?.displayName ?? undefined,
                      link,
                    }),
                  );
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? 'Copied' : 'Copy invite message'}
              </Button>
            </div>
          </>
        )}
        <div className="vtt-session-head">
          <span className="vtt-muted">Stop every invite link that is still in use.</span>
          {confirm === 'reset-invites' ? (
            <span className="vtt-form-row">
              <ToolButton
                label="Yes, stop all invite links"
                danger
                onClick={() =>
                  void run(async () => {
                    await campaignApi('DELETE', 'invites');
                    setLink(undefined);
                    setConfirm(undefined);
                    setNote(
                      'Every invite link has stopped working. Make a new one when you need it.',
                    );
                  })
                }
              >
                <RotateCcw size={14} />
              </ToolButton>
              <ToolButton label="Cancel" onClick={() => setConfirm(undefined)}>
                ×
              </ToolButton>
            </span>
          ) : (
            <ToolButton label="Reset invite links…" onClick={() => setConfirm('reset-invites')}>
              <RotateCcw size={14} />
            </ToolButton>
          )}
        </div>
      </section>
    </>
  );
}
