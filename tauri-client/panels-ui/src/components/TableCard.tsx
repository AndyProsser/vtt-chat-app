import { HoverCard } from '@radix-ui/themes';
import { RSVP_CHOICES, whenLabel, type RsvpChoice } from '@vtt-chat-app/shared';
import { CalendarClock, Check, Clock, Crown, User, Users, X } from 'lucide-react';

import type { NextSession } from '../hooks/useTableSessions.js';
import { avatarColor } from '../lib/avatarColor.js';
import { initials } from '../lib/rail.js';
import type { CampaignSummary } from '../types/index.js';
import { Portrait } from './Portrait.js';

const ICONS: Record<RsvpChoice, typeof Check> = { yes: Check, late: Clock, no: X };

/**
 * One table in a table selector (the top bar's switcher and the first-run chooser), the same everywhere: your
 * role as a round badge on the left, the table's name and how many play, who the DM is, and under it, joined on,
 * the next session with your answer. Pressing the card chooses the table; the session strip is separate, so
 * answering a session never changes tables. The current table is shown by its styling, not a tick.
 */
export function TableCard({
  table,
  current,
  busy,
  session,
  onChoose,
  onRsvp,
}: {
  table: CampaignSummary;
  current: boolean;
  busy: boolean;
  session?: NextSession;
  onChoose: () => void;
  onRsvp: (status: RsvpChoice) => void;
}) {
  const dm = table.role === 'dm';
  const RoleIcon = dm ? Crown : User;
  return (
    <div className="vtt-table" data-current={current} data-role={dm ? 'dm' : 'player'}>
      <button
        type="button"
        className="vtt-table-main"
        aria-current={current ? 'true' : undefined}
        disabled={busy}
        onClick={() => {
          if (!current) onChoose();
        }}
      >
        <span
          className="vtt-table-role"
          aria-label={dm ? 'You are the DM here' : 'You are a player here'}
        >
          <RoleIcon size={18} aria-hidden />
        </span>
        <span className="vtt-table-text">
          <span className="vtt-table-line">
            <b className="vtt-table-name" title={table.name}>
              {table.name}
            </b>
            {typeof table.playerCount === 'number' && (
              <span className="vtt-table-count" title="Players at this table">
                <Users size={13} aria-hidden />
                {table.playerCount}
              </span>
            )}
          </span>
          {table.dmName && (
            <span className="vtt-table-dm">
              <i
                className="vtt-chip-av vtt-mini-av"
                style={{ background: avatarColor(table.dmUserId ?? table.dmName) }}
              >
                <Portrait
                  avatarUrl={table.dmAvatarUrl}
                  fallback={initials(table.dmName)}
                  size={10}
                />
              </i>
              <span>{table.dmName}</span>
            </span>
          )}
        </span>
      </button>
      {session && (
        <div className="vtt-table-session">
          <CalendarClock size={12} aria-hidden />
          <HoverCard.Root openDelay={250}>
            <HoverCard.Trigger>
              <span className="vtt-table-when" tabIndex={0}>
                {session.title} · {whenLabel(session.startsAt, Date.now())}
              </span>
            </HoverCard.Trigger>
            <HoverCard.Content size="1" maxWidth="260px">
              <SessionDetails session={session} />
            </HoverCard.Content>
          </HoverCard.Root>
          <span className="vtt-rsvp" role="group" aria-label={`Your answer for ${session.title}`}>
            {RSVP_CHOICES.map((choice) => {
              const Icon = ICONS[choice.status];
              return (
                <button
                  key={choice.status}
                  type="button"
                  className="vtt-rsvp-button"
                  aria-label={choice.label}
                  title={choice.label}
                  aria-pressed={session.mine === choice.status}
                  onClick={() => onRsvp(choice.status)}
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
}

/** The session's description and how the players have answered (the DM, who set it up, is left out). */
export function SessionDetails({ session }: { session: NextSession }) {
  const { going, late, declined, unconfirmed } = session.tally;
  const rows: [string, number | null][] = [
    ['Going', going],
    ['Late', late],
    ['Declined', declined],
    ['Not confirmed', unconfirmed],
  ];
  return (
    <div className="vtt-table-details">
      {session.notes.trim() !== '' && <p className="vtt-table-notes">{session.notes.trim()}</p>}
      {rows
        .filter(([, n]) => n !== null)
        .map(([label, n]) => (
          <div key={label} className="vtt-table-tally">
            <span>{label}</span>
            <b>{n}</b>
          </div>
        ))}
    </div>
  );
}
