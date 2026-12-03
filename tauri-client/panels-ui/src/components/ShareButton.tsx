import { ContextMenu } from '@radix-ui/themes';
import { EyeOff, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';

import { avatarColor } from '../lib/avatarColor.js';
import { shareState, toggleRecipient, type ShareState } from '../lib/handoutList.js';
import { playerLines } from '../lib/players.js';
import { initials, memberAvatar } from '../lib/rail.js';
import { accountErrorMessage, campaignApi } from '../lib/tauriBridge.js';
import type { Handout, Member } from '../types/index.js';
import { Portrait } from './Portrait.js';
import { ToolButton } from './ToolButton.js';

/** Hidden is the crossed-out eye, the same as "Hide handout" in its menu. */
const ICON: Record<ShareState, typeof EyeOff> = { none: EyeOff, some: UserPlus, all: Users };

/** Who has it, in words, for the tooltip. Only the DM is told the names. */
function describe(state: ShareState, isDm: boolean, names: string[]): string {
  if (!isDm) return 'Shared with you. Click to share it with the party';
  if (state === 'all') return 'Shared with the party';
  const how = 'Click to share it with the party, right-click to choose players';
  return state === 'none'
    ? `Not shared yet. ${how}`
    : `Shared with ${names.join(', ') || 'chosen players'}. ${how}`;
}

/**
 * The share button on a handout. The DM's left-click shares it with the party and its right-click lists the
 * players (tick one to give it to them, tick again to take it back), with "Hide handout" under a separator. A player
 * sees the button only on a handout shown to them privately, and passes it to the whole party; nothing finer.
 * Its icon and colour say who has it: nobody, some, or all.
 */
export function ShareButton({
  handout,
  players,
  isDm,
  onChanged,
  onError,
}: {
  handout: Handout;
  /** The other players at the table (not the DM). */
  players: Member[];
  isDm: boolean;
  /** The list should be fetched again. */
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const state = shareState(handout);
  const recipients = handout.recipients ?? [];
  const names = players
    .filter((p) => recipients.includes(p.userId))
    .map((p) => playerLines(p).primary);
  const Icon = ICON[state];

  async function post(action: 'show' | 'hide' | 'share-party', body: object = {}) {
    setBusy(true);
    try {
      await campaignApi('POST', `handouts/${handout.id}/${action}`, body);
    } catch (e) {
      onError(isDm ? accountErrorMessage(e) : 'That handout is no longer shared with you.');
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  if (!isDm && state !== 'some') return null;

  const button = (
    <ToolButton
      label={describe(state, isDm, names)}
      className={`vtt-share vtt-share-${state}`}
      data-share={state}
      disabled={busy}
      onClick={() => {
        if (isDm && state === 'all') return; // it only ever adds: a stray click never pulls it back
        void post(isDm ? 'show' : 'share-party', isDm ? { to: 'all' } : {});
      }}
    >
      <Icon size={14} />
    </ToolButton>
  );
  if (!isDm) return button;

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger>
        <span className="vtt-share-wrap">{button}</span>
      </ContextMenu.Trigger>
      <ContextMenu.Content size="1">
        <ContextMenu.Label>Give to</ContextMenu.Label>
        {players.length === 0 && <ContextMenu.Item disabled>No players yet</ContextMenu.Item>}
        {players.map((m) => {
          const { primary, secondary } = playerLines(m);
          const ticked = recipients.includes(m.userId);
          return (
            <ContextMenu.CheckboxItem
              key={m.userId}
              checked={ticked}
              onSelect={(e) => {
                e.preventDefault(); // stay open, so several players can be ticked in turn
                const next = toggleRecipient(recipients, m.userId);
                if (next.length === 0) void post('hide');
                else void post('show', { to: next });
              }}
            >
              <span className="vtt-give-row">
                <span className="vtt-av vtt-av-sm" style={{ background: avatarColor(m.userId) }}>
                  <Portrait avatarUrl={memberAvatar(m)} fallback={initials(primary)} size={13} />
                </span>
                <b>{primary}</b>
                {secondary && <span className="vtt-muted">{secondary}</span>}
              </span>
            </ContextMenu.CheckboxItem>
          );
        })}
        <ContextMenu.Separator />
        <ContextMenu.Item disabled={state === 'none'} onSelect={() => void post('hide')}>
          <EyeOff size={14} /> Hide handout
        </ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu.Root>
  );
}
