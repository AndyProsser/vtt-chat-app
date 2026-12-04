import { HoverCard } from '@radix-ui/themes';
import { RSVP_CHOICES, whenLabel, type RsvpChoice } from '@vtt-chat-app/shared';
import { CalendarClock, Check, Clock, Crown, User, Users, X } from 'lucide-react';

import type { NextSession } from '../hooks/useTableSessions.js';
import { avatarColor } from '../lib/avatarColor.js';
import { badgeText } from '../lib/badge.js';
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
  unread,
  onChoose,
  onRsvp,
}: {
  table: CampaignSummary;
  current: boolean;
  busy: boolean;
  session?: NextSession;
  /** What happened here while you were elsewhere, at your notification level (the switcher only). */
  unread?: { text: string | undefined; live: boolean };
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
            {unread?.live && (
              <span
                className="vtt-table-live"
                role="img"
                aria-label="A recording just started here"
              />
            )}
            {unread?.text && (
              <span className="vtt-table-unread" role="img" aria-label={`${unread.text} new here`}>
                {unread.text}
              </span>
            )}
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
          <When session={session} />
          <span className="vtt-rsvp" role="group" aria-label={`Your answer for ${session.title}`}>
            {RSVP_CHOICES.map((choice) => {
              const Icon = ICONS[choice.status];
              const n = COUNT[choice.status](session.tally);
              return (
                <button
                  key={choice.status}
                  type="button"
                  className="vtt-rsvp-button"
                  aria-label={choice.label}
                  title={`${choice.label}: ${n}`}
                  aria-pressed={session.mine === choice.status}
                  // Once you have answered, the other answers fade: a glance says you are done. They still work.
                  data-dim={session.mine && session.mine !== choice.status ? 'true' : undefined}
                  // The DM confirmed the session by making it, so there is nothing for them to answer.
                  disabled={dm}
                  onClick={() => onRsvp(choice.status)}
                >
                  <Icon size={12} />
                  {badgeText(n) && (
                    <span className="vtt-badge vtt-badge-sm" aria-hidden="true">
                      {badgeText(n)}
                    </span>
                  )}
                </button>
              );
            })}
          </span>
        </div>
      )}
    </div>
  );
}

const COUNT: Record<RsvpChoice, (t: NextSession['tally']) => number> = {
  yes: (t) => t.going,
  late: (t) => t.late,
  no: (t) => t.declined,
};

/** When the session is. With a description, hovering (or focusing) it shows that description: nothing else. */
function When({ session }: { session: NextSession }) {
  const label = `${session.title} · ${whenLabel(session.startsAt, Date.now())}`;
  if (session.notes.trim() === '')
    return <span className="vtt-table-when vtt-table-when-plain">{label}</span>;
  return (
    <HoverCard.Root openDelay={250}>
      <HoverCard.Trigger>
        <span className="vtt-table-when" tabIndex={0}>
          {label}
        </span>
      </HoverCard.Trigger>
      <HoverCard.Content size="1" maxWidth="260px">
        <SessionDetails notes={session.notes} />
      </HoverCard.Content>
    </HoverCard.Root>
  );
}

/** The session's description, and nothing else. */
export function SessionDetails({ notes }: { notes: string }) {
  return <p className="vtt-table-notes">{notes.trim()}</p>;
}
