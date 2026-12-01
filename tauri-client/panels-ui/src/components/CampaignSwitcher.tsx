import { Popover, TextField } from '@radix-ui/themes';
import { RSVP_CHOICES, whenLabel, type RsvpChoice } from '@vtt-chat-app/shared';
import {
  CalendarClock,
  Check,
  Clock,
  Compass,
  Crown,
  KeyRound,
  Plus,
  Swords,
  UserPlus,
  X,
} from 'lucide-react';
import { useState } from 'react';

import { useAccount } from '../hooks/useAccount.js';
import { useTableSessions } from '../hooks/useTableSessions.js';
import { switchCampaign } from '../lib/campaignSwitch.js';
import { useTableStore } from '../lib/tableStore.js';
import { InviteSection } from './campaign/InviteSection.js';
import { OpenCampaigns } from './settings/OpenCampaigns.js';
import { ToolButton } from './ToolButton.js';

const ICONS: Record<RsvpChoice, typeof Check> = { yes: Check, late: Clock, no: X };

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
  const { next, rsvp } = useTableSessions(status?.campaigns.map((c) => c.id) ?? [], open);
  const [rsvpError, setRsvpError] = useState<string>();
  if (!status) return null;
  const current = status.campaigns.find((c) => c.id === status.campaignId);
  // A DM cannot leave a campaign that is recording; players come and go.
  const held = recording && current?.role === 'dm';
  const label = current?.name ?? 'Campaign';
  const isCurrentDm = current?.role === 'dm';
  const toggle = (which: Expander) => setExpander((now) => (now === which ? null : which));
  const closeDown = (switched: boolean) => {
    if (!switched) return;
    setExpander(null);
    setOpen(false);
  };
  const tools: { id: Expander; label: string; icon: typeof Plus; show: boolean }[] = [
    { id: 'invite', label: 'Invite players', icon: UserPlus, show: isCurrentDm },
    { id: 'new', label: 'New campaign', icon: Plus, show: true },
    { id: 'find', label: 'Find a table', icon: Compass, show: true },
    { id: 'code', label: 'Enter an invite code', icon: KeyRound, show: true },
  ];
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger>
        <ToolButton
          label={held ? 'Stop the recording before switching campaigns' : 'Switch campaign'}
          text={label}
        >
          <Swords size={15} />
        </ToolButton>
      </Popover.Trigger>
      <Popover.Content size="1" width="360px" align="start">
        <div className="vtt-groups">
          <div className="vtt-switch-head">
            <b>Campaigns</b>
            <span className="vtt-switch-tools" role="toolbar" aria-label="Campaign actions">
              {tools
                .filter((t) => t.show)
                .map((t) => (
                  <ToolButton
                    key={t.id}
                    label={t.label}
                    pressed={expander === t.id}
                    onClick={() => toggle(t.id)}
                  >
                    <t.icon size={14} />
                  </ToolButton>
                ))}
            </span>
          </div>
          {expander === 'invite' && isCurrentDm && (
            <div className="vtt-switch-section">
              <InviteSection />
            </div>
          )}
          {expander === 'find' && (
            <div className="vtt-switch-section">
              <OpenCampaigns />
            </div>
          )}
          {expander === 'new' && (
            <form
              className="vtt-form-row vtt-switch-section"
              onSubmit={(e) => {
                e.preventDefault();
                void switchCampaign(() => account.addCampaign('create', name)).then((switched) => {
                  if (switched) setName('');
                  closeDown(switched);
                });
              }}
            >
              <TextField.Root
                size="1"
                style={{ flex: 1 }}
                aria-label="New campaign"
                placeholder="New campaign (you will be its DM)…"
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
              className="vtt-form-row vtt-switch-section"
              onSubmit={(e) => {
                e.preventDefault();
                void switchCampaign(() => account.addCampaign('join', code)).then((switched) => {
                  if (switched) setCode('');
                  closeDown(switched);
                });
              }}
            >
              <TextField.Root
                size="1"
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
          {status.campaigns.map((c) => {
            const n = next[c.id];
            return (
              <div key={c.id} className="vtt-campaign-row">
                <button
                  type="button"
                  className="vtt-campaign"
                  title={c.name}
                  disabled={account.busy || held || c.id === status.campaignId}
                  onClick={() =>
                    void switchCampaign(() => account.selectCampaign(c.id)).then(closeDown)
                  }
                >
                  <span className="vtt-campaign-name">
                    {c.role === 'dm' && <Crown size={13} aria-label="You are the DM" />}
                    <span>{c.name}</span>
                  </span>
                  {c.id === status.campaignId && (
                    <Check size={14} aria-label="Current" className="vtt-campaign-check" />
                  )}
                </button>
                {n && (
                  <div className="vtt-campaign-next">
                    <CalendarClock size={12} aria-hidden="true" />
                    <span className="vtt-campaign-when" title={n.title}>
                      {n.title} · {whenLabel(n.startsAt, Date.now())}
                    </span>
                    <span
                      className="vtt-rsvp"
                      role="group"
                      aria-label={`Your answer for ${n.title}`}
                    >
                      {RSVP_CHOICES.map((choice) => {
                        const Icon = ICONS[choice.status];
                        return (
                          <button
                            key={choice.status}
                            type="button"
                            className="vtt-rsvp-button"
                            aria-label={choice.label}
                            title={choice.label}
                            aria-pressed={n.mine === choice.status}
                            onClick={() => {
                              setRsvpError(undefined);
                              void rsvp(c.id, n.id, choice.status).catch(() =>
                                setRsvpError('Could not save your answer.'),
                              );
                            }}
                          >
                            <Icon size={12} />
                          </button>
                        );
                      })}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
          {held && (
            <span className="vtt-muted">
              A recording is running. Stop it before switching campaigns.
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
