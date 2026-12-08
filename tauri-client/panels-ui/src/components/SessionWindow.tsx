import { splitTaleTitle } from '@vtt-chat-app/shared';
import { useEffect, useState } from 'react';

import { useAccount } from '../hooks/useAccount.js';
import { useDevBuilds } from '../hooks/useDevBuilds.js';
import { useRecordingSummaries } from '../hooks/useRecordingSummaries.js';
import { useTableFeed } from '../hooks/useTableFeed.js';
import { sessionIdFromHash, sessionTabFromHash } from '../lib/panelName.js';
import { isDm } from '../lib/tableModel.js';
import { useTableStore } from '../lib/tableStore.js';
import { sessionConfigureWindow } from '../lib/tauriBridge.js';
import { viewRequestWaiting, watchView } from '../lib/viewRequest.js';
import { SessionTabs } from './SessionTabs.js';
import { TranscriptTab } from './TranscriptTab.js';

/**
 * One recorded session in a window of its own (`#session/<id>`, optionally `/<tab>`), opened by the pop-out button in
 * History: the same tabs, so a DM can keep a tale or the notes beside the chat. The title bar carries the
 * storyteller's title for the session.
 */
export function SessionWindow() {
  const id = sessionIdFromHash(window.location.hash);
  const tab = sessionTabFromHash(window.location.hash);
  const { summaries, error } = useRecordingSummaries(id);
  // The raw transcript is the DM's, and shown only with "Include dev builds" on, as in History.
  useTableFeed(true);
  const { status } = useAccount();
  const members = useTableStore((s) => s.members);
  const transcript = useDevBuilds() && isDm(members, status?.userId ?? null);
  // Recall asks for a transcript time: show its tab, now (a request was waiting when this opened) or later.
  const [signal, setSignal] = useState(() => (id && viewRequestWaiting('transcript', id) ? 1 : 0));
  useEffect(
    () => (id ? watchView('transcript', id, () => setSignal((n) => n + 1)) : undefined),
    [id],
  );
  const title = summaries
    ? (splitTaleTitle(summaries.find((s) => s.kind === 'session')?.text ?? '').title ??
      'Recorded session')
    : undefined;
  useEffect(() => {
    if (title) void sessionConfigureWindow(title).catch(() => undefined);
  }, [title]);
  return (
    <div className="vtt-settings vtt-panel-pad">
      {!id && <span className="vtt-muted">This is not a session window address.</span>}
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {id && !summaries && !error && <span className="vtt-muted">Loading…</span>}
      {summaries?.length === 0 && (
        <span className="vtt-muted">No summary yet: it appears once processing finishes.</span>
      )}
      {summaries && (
        <SessionTabs
          summaries={summaries}
          {...(tab ? { initialTab: tab } : {})}
          transcriptSignal={signal}
          {...(transcript && id ? { transcript: <TranscriptTab id={id} /> } : {})}
        />
      )}
    </div>
  );
}
