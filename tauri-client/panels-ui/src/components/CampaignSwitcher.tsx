import { Popover, TextField } from '@radix-ui/themes';
import { KeyRound, Plus, Swords } from 'lucide-react';
import { useState } from 'react';

import { activityText, shownCount, showsDot, totalShown } from '@vtt-chat-app/shared';

import { useAccount } from '../hooks/useAccount.js';
import { useTableSessions } from '../hooks/useTableSessions.js';
import { useActivityStore } from '../lib/activityStore.js';
import { campaignTools } from '../lib/campaignTools.js';
import { switchCampaign } from '../lib/campaignSwitch.js';
import { useTableStore } from '../lib/tableStore.js';
import { accountAddCampaign } from '../lib/tauriBridge.js';
import { InviteSection } from './campaign/InviteSection.js';
import { OpenCampaigns } from './settings/OpenCampaigns.js';
import { TableCard } from './TableCard.js';
import { ToolButton } from './ToolButton.js';

/** The four things the switcher can unfold. Only one is open at a time; its button again closes it. */
type Expander = 'invite' | 'new' | 'find' | 'code';

/**
 * Which campaign this window is in. A player can be in several (each with its own DM); choosing one
 * leaves the current table and voice room and joins the other, closing every open panel (and, if the person was in
 * voice, rejoining the new room muted). Four buttons at the top right unfold the rest, one at a time: invite
 * players (the DM of the current campaign only), start a campaign, find an open table, or enter an invite code.
 */
export function CampaignSwitcher() {
  const account = useAccount();
  const { status } = account;
  const [open, setOpen] = useState(false);
  const [expander, setExpander] = useState<Expander | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const recording = useTableStore((s) => s.recording !== null);
  const { next, rsvp } = useTableSessions(status?.campaigns ?? [], open);
  const activity = useActivityStore((s) => s.activity);
  const level = useActivityStore((s) => s.level);
  const [rsvpError, setRsvpError] = useState<string>();
  if (!status) return null;
  const current = status.campaigns.find((c) => c.id === status.campaignId);
  // A DM cannot leave a campaign that is recording; players come and go.
  const held = recording && current?.role === 'dm';
  const label = current?.name ?? 'Tables';
  const isCurrentDm = current?.role === 'dm';
  const elsewhere = totalShown(activity, level, status.campaignId);
  const toggle = (which: Expander) => setExpander((now) => (now === which ? null : which));
  const closeDown = (switched: boolean) => {
    if (!switched) return;
    setExpander(null);
    setOpen(false);
  };
  const tools = campaignTools({ isDm: isCurrentDm, canCreate: status.canCreateCampaign });
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Opening shows fresh counts: the list is read again from the server, and nothing is shown stale.
        if (next)
          void accountAddCampaign('refresh', '').then(
            (fresh) => fresh && account.applyStatus(fresh),
            () => undefined,
          );
      }}
    >
      <Popover.Trigger>
        <ToolButton
          label={
            held
              ? 'Stop the recording before switching tables'
              : elsewhere > 0
                ? `Switch table: ${elsewhere} new on other tables`
                : 'Switch table'
          }
          text={label}
          badge={open ? 0 : elsewhere}
        >
          <Swords size={15} />
        </ToolButton>
      </Popover.Trigger>
      <Popover.Content
        size="1"
        width="360px"
        align="start"
        // Focus would land on the first button (Invite) and open its tooltip; tips are for hovering.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="vtt-groups">
          <div className="vtt-switch-head">
            <b>Tables</b>
            <span className="vtt-switch-tools" role="toolbar" aria-label="Table actions">
              {tools
                .filter((t) => t.show)
                .map((t) => (
                  <ToolButton
                    key={t.id}
                    label={t.label}
                    pressed={expander === t.id}
                    disabled={t.disabled}
                    onClick={() => toggle(t.id)}
                  >
                    <t.icon size={14} />
                  </ToolButton>
                ))}
            </span>
          </div>
          {expander === 'invite' && isCurrentDm && (
            <div>
              <InviteSection />
            </div>
          )}
          {expander === 'find' && (
            <div className="vtt-switch-bare">
              <OpenCampaigns />
            </div>
          )}
          {expander === 'new' && (
            <form
              className="vtt-form-row vtt-switch-section vtt-switch-form"
              onSubmit={(e) => {
                e.preventDefault();
                void switchCampaign(() => account.addCampaign('create', name)).then((switched) => {
                  if (switched) setName('');
                  closeDown(switched);
                });
              }}
            >
              <TextField.Root
                size="2"
                style={{ flex: 1 }}
                aria-label="New table"
                placeholder="New table (you will be its DM)…"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <ToolButton
                label="Create it"
                submit
                disabled={name.trim() === '' || account.busy || held}
              >
                <Plus size={14} />
              </ToolButton>
            </form>
          )}
          {expander === 'code' && (
            <form
              className="vtt-form-row vtt-switch-section vtt-switch-form"
              onSubmit={(e) => {
                e.preventDefault();
                void switchCampaign(() => account.addCampaign('join', code)).then((switched) => {
                  if (switched) setCode('');
                  closeDown(switched);
                });
              }}
            >
              <TextField.Root
                size="2"
                style={{ flex: 1 }}
                aria-label="Invite code"
                placeholder="Invite code…"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <ToolButton
                label="Join with this code"
                submit
                disabled={code.trim() === '' || account.busy || held}
              >
                <KeyRound size={14} />
              </ToolButton>
            </form>
          )}
          {status.campaigns.map((c) => (
            <TableCard
              key={c.id}
              table={c}
              current={c.id === status.campaignId}
              busy={account.busy || held}
              session={next[c.id]}
              unread={{
                text: activityText(shownCount(activity[c.id], level)),
                live: showsDot(activity[c.id], level),
              }}
              onChoose={() =>
                void switchCampaign(() => account.selectCampaign(c.id)).then(closeDown)
              }
              onRsvp={(choice) => {
                const n = next[c.id];
                if (!n) return;
                setRsvpError(undefined);
                void rsvp(c.id, n.id, choice).catch(() =>
                  setRsvpError('Could not save your answer.'),
                );
              }}
            />
          ))}
          {held && (
            <span className="vtt-muted">
              A recording is running. Stop it before switching tables.
            </span>
          )}
          {rsvpError && (
            <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
              {rsvpError}
            </div>
          )}
          {account.error && (
            <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
              {account.error}
            </div>
          )}
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}
