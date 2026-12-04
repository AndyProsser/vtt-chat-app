import { Text } from '@radix-ui/themes';
import {
  RSVP_CHOICES,
  nextSession,
  sessionTally,
  whenLabel,
  type RsvpChoice,
} from '@vtt-chat-app/shared';
import { Icon, type IconName } from '@vtt-chat-app/ui-kit';
import { useEffect, useState } from 'react';

import { avatarSrc } from '../../lib/account.js';
import { badgeText } from '../../lib/phone/badge.js';
import { answerRsvp, sessions } from '../../lib/phone/phoneApi.js';
import { initials } from '../../lib/phone/rail.js';
import type { CampaignItem, SessionItem } from '../../types/phone.js';

const ICON: Record<RsvpChoice, IconName> = { yes: 'check', late: 'clock', no: 'x' };

/**
 * One table in the picker, laid out as the desktop's card is: your role as a round badge, the table's name and how
 * many play, the DM, and the next session joined underneath with your answer. Pressing the card chooses the table;
 * the session strip is separate, so answering never changes tables. The current table is shown by its styling. The
 * session's details (description and how the players answered) sit behind an expander, since a phone cannot hover.
 * Keep in step with `TableCard` in the desktop app.
 */
export function TableCard({
  table,
  current,
  unread,
  onPick,
}: {
  table: CampaignItem;
  current: boolean;
  /** What happened here while you were elsewhere, at your notification level. */
  unread?: { text: string | undefined; live: boolean };
  onPick: () => void;
}) {
  const dm = table.role === 'dm';
  const picture = avatarSrc(table.dmAvatarUrl);
  return (
    <div className="phone-table" data-current={current} data-role={dm ? 'dm' : 'player'}>
      <button
        type="button"
        className="phone-table-main"
        aria-current={current ? 'true' : undefined}
        onClick={() => {
          if (!current) onPick();
        }}
      >
        <span
          className="phone-table-role"
          aria-label={dm ? 'You are the DM here' : 'You are a player here'}
        >
          <Icon name={dm ? 'crown' : 'userRound'} size={20} />
        </span>
        <span className="phone-table-text">
          <span className="phone-table-line">
            <b className="phone-table-name" title={table.name}>
              {table.name}
            </b>
            {unread?.live && (
              <span
                className="phone-table-live"
                role="img"
                aria-label="A recording just started here"
              />
            )}
            {unread?.text && (
              <span
                className="phone-table-unread"
                role="img"
                aria-label={`${unread.text} new here`}
              >
                {unread.text}
              </span>
            )}
            {typeof table.playerCount === 'number' && (
              <span className="phone-table-count">
                <Icon name="users" size={14} />
                {table.playerCount}
              </span>
            )}
          </span>
          {table.dmName && (
            <span className="phone-table-dm">
              <span className="phone-table-av">
                {picture ? <img src={picture} alt="" /> : initials(table.dmName)}
              </span>
              <span>{table.dmName}</span>
            </span>
          )}
        </span>
      </button>
      <TableSession table={table} />
    </div>
  );
}

/** The next session of one table with its quick answer and, folded away, its details. Nothing when there is none. */
function TableSession({ table }: { table: CampaignItem }) {
  const [next, setNext] = useState<SessionItem>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    sessions(table.id)
      .then((list) => alive && setNext(nextSession(list, Date.now())))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [table.id]);

  if (!next) return null;
  const answer = (status: RsvpChoice) => {
    const before = next.mine;
    setError(false);
    setNext({ ...next, mine: status });
    answerRsvp(table.id, next.session.id, status).catch(() => {
      setNext((cur) => (cur ? { ...cur, mine: before } : cur));
      setError(true);
    });
  };
  const tally = sessionTally(next.rsvps ?? [], table.dmUserId);
  const count: Record<RsvpChoice, number> = {
    yes: tally.going,
    late: tally.late,
    no: tally.declined,
  };
  const notes = next.session.notes.trim();
  return (
    <div className="phone-table-session">
      <div className="phone-table-strip">
        <Icon name="sessions" size={14} />
        <Text size="2" color="gray" className="phone-table-when">
          {next.session.title} · {whenLabel(next.session.startsAt, Date.now())}
        </Text>
        <span
          className="phone-rsvp"
          role="group"
          aria-label={`Your answer for ${next.session.title}`}
        >
          {RSVP_CHOICES.map((c) => (
            <button
              key={c.status}
              type="button"
              className="phone-rsvp-button"
              aria-label={c.label}
              title={`${c.label}: ${count[c.status]}`}
              aria-pressed={next.mine === c.status}
              // Once you have answered, the other answers fade: a glance says you are done. They still work.
              data-dim={next.mine && next.mine !== c.status ? 'true' : undefined}
              // The DM confirmed the session by making it, so there is nothing for them to answer.
              disabled={table.role === 'dm'}
              onClick={() => answer(c.status)}
            >
              <Icon name={ICON[c.status]} size={16} />
              {badgeText(count[c.status]) && (
                <span className="phone-badge" aria-hidden="true">
                  {badgeText(count[c.status])}
                </span>
              )}
            </button>
          ))}
        </span>
        {notes !== '' && (
          <button
            type="button"
            className="phone-table-expand"
            aria-expanded={open}
            aria-label="Session description"
            onClick={() => setOpen((o) => !o)}
          >
            <Icon name="chevronDown" size={16} />
          </button>
        )}
      </div>
      {error && (
        <Text size="1" color="red" role="alert">
          Could not save
        </Text>
      )}
      {open && notes !== '' && (
        <div className="phone-table-details">
          <p className="phone-table-notes">{notes}</p>
        </div>
      )}
    </div>
  );
}
