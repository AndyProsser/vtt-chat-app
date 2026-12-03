import { pickQuip, type Quip } from '@vtt-chat-app/ui-kit';
import { useState } from 'react';

import { useTableSessions } from '../hooks/useTableSessions.js';
import type { CampaignSummary } from '../types/index.js';
import { TableCard } from './TableCard.js';

let lastQuip: Quip | undefined;

/**
 * Which table to open, when a person is in more than one: the same card the switcher uses for each, and a dry word from someone who never existed. The word is chosen once
 * per visit and never the one shown last time.
 */
export function CampaignChooser({
  campaigns,
  name,
  busy,
  onChoose,
}: {
  campaigns: CampaignSummary[];
  name: string | null;
  busy: boolean;
  onChoose: (id: string) => void;
}) {
  const [quip] = useState(() => (lastQuip = pickQuip(Math.random, lastQuip)));
  const { next, rsvp } = useTableSessions(campaigns, true);
  const [rsvpError, setRsvpError] = useState<string>();
  return (
    <div className="vtt-chooser">
      <header className="vtt-chooser-head">
        <h2>Choose a table</h2>
        <p>{name ? `Welcome back, ${name}. The table is waiting.` : 'The table is waiting.'}</p>
      </header>
      <ul className="vtt-chooser-list">
        {campaigns.map((c) => (
          <li key={c.id}>
            <TableCard
              table={c}
              current={false}
              busy={busy}
              session={next[c.id]}
              onChoose={() => onChoose(c.id)}
              onRsvp={(choice) => {
                const n = next[c.id];
                if (!n) return;
                setRsvpError(undefined);
                void rsvp(c.id, n.id, choice).catch(() =>
                  setRsvpError('Could not save your answer.'),
                );
              }}
            />
          </li>
        ))}
      </ul>
      {rsvpError && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {rsvpError}
        </div>
      )}
      <figure className="vtt-quip">
        <blockquote>{`“${quip.quote}”`}</blockquote>
        <figcaption>{`— ${quip.by}`}</figcaption>
      </figure>
    </div>
  );
}
