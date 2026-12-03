import { TextField } from '@radix-ui/themes';
import { summaryBlurb, type HistoryTabId } from '@vtt-chat-app/shared';
import { ChevronDown, ChevronRight, Circle, MailOpen, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useAccount } from '../hooks/useAccount.js';
import { useRecordingSummaries } from '../hooks/useRecordingSummaries.js';
import { useDevBuilds } from '../hooks/useDevBuilds.js';
import { useCampaignQuery } from '../hooks/useCampaignQuery.js';
import { useReadAfter } from '../hooks/useReadAfter.js';
import { useTableFeed } from '../hooks/useTableFeed.js';
import {
  canDeleteSession,
  audioDeletionNote,
  clock,
  durationLabel,
  sessionHeading,
  shownHits,
  snippetMarkdown,
  snippetParts,
  speakerName,
  summaryLabel,
  type RecordingItem,
  type SearchHit,
  transcriptRows,
  type TranscriptRow,
  type SceneMarker,
  type Utterance,
} from '../lib/history.js';
import { markFirst } from '../lib/highlight.js';
import { unreadCount } from '../lib/sessionReads.js';
import { useSessionReads } from '../lib/sessionReadStore.js';
import { isDm } from '../lib/tableModel.js';
import { useTableStore } from '../lib/tableStore.js';
import {
  accountErrorMessage,
  campaignApi,
  recordsSearch,
  sessionViewOpen,
} from '../lib/tauriBridge.js';
import { HeaderActions } from './HeaderActions.js';
import { MarkdownView } from './MarkdownView.js';
import { SessionTabs } from './SessionTabs.js';
import { SessionDelete } from './SessionDelete.js';
import { EmptyState } from './EmptyState.js';
import { ToolButton } from './ToolButton.js';

const statusWord = (status: string): string =>
  ({
    recording: 'recording now',
    stopped: 'waiting to process',
    processing: 'processing',
    failed: 'processing failed',
  })[status] ?? status;

const dateOf = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/**
 * The campaign's recorded sessions: when, how long, and their tales, plus a search across them. What each
 * person sees is decided by the server: the DM's brief and the scribe's notes come back to the DM alone, so
 * this screen shows whatever it is given. The one choice made here: the raw transcript (which the server
 * gives only to the DM) is shown only when the DM has dev builds on. It is a diagnostic view, not the record
 * the table reads (decided 2026-11-17).
 */
export function HistoryPanel({ embedded = false }: { embedded?: boolean }) {
  useTableFeed(!embedded);
  const { status } = useAccount();
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, status?.userId ?? null);
  const transcript = useDevBuilds() && dm;
  const { data, error, reload } = useCampaignQuery<{ recordings: RecordingItem[] }>(
    'recordings',
    [],
  );
  const [openId, setOpenId] = useState<string>();
  // Where a search result sent us: the tab to open on and the words to mark. `seq` remounts the detail for each hit.
  const [landing, setLanding] = useState<{ tab: HistoryTabId; mark: string; seq: number }>();
  const bump = useSessionReads((s) => s.bump);
  // The server removes a deleted session in the background (its audio first), so hide it here at once.
  // (Declared before it is read: reading a `const` earlier throws, which blanked this whole panel in 0.5.3 to 0.5.4.)
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const recordings = (data?.recordings ?? []).filter((r) => !gone.has(r.id));
  const devBuilds = useDevBuilds();
  const unread = unreadCount(recordings);
  /** Changes this person's read marks, then fetches the list again (and tells the History icon). */
  async function setRead(ids: string[], read: boolean) {
    try {
      await Promise.all(
        ids.map((id) => campaignApi('POST', `recordings/${id}/${read ? 'read' : 'unread'}`)),
      );
    } catch {
      /* the list below shows the truth either way */
    }
    reload();
    bump();
  }
  // A session that stays open five seconds counts as read (only if it was not already).
  useReadAfter(openId, (id) => {
    if (recordings.find((r) => r.id === id)?.read === false) void setRead([id], true);
  });
  function removed(id: string) {
    setGone((g) => new Set(g).add(id));
    setOpenId(undefined);
    reload();
  }

  return (
    <div className="vtt-sessions">
      {!embedded && <h2 className="vtt-head vtt-panel-title">Session history</h2>}
      <SearchBox
        known={new Set(recordings.map((r) => r.id))}
        onOpen={(hit) => {
          setOpenId(hit.recordingId);
          setLanding((l) => ({
            tab: hit.tab ?? 'tale',
            mark: snippetParts(hit.snippet).find((p) => p.mark)?.text ?? '',
            seq: (l?.seq ?? 0) + 1,
          }));
        }}
      />
      {unread > 0 && (
        <HeaderActions>
          <ToolButton
            label="Mark every session as read"
            onClick={() =>
              void setRead(
                recordings.filter((r) => r.read === false).map((r) => r.id),
                true,
              )
            }
          >
            <MailOpen size={14} />
          </ToolButton>
        </HeaderActions>
      )}
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {data && recordings.length === 0 && (
        <EmptyState>
          No recorded sessions yet. When the DM records a session, its summary appears here once it
          has been processed.
        </EmptyState>
      )}
      {recordings.map((r) => (
        <Recording
          key={r.id}
          item={r}
          dm={dm}
          transcript={transcript}
          open={openId === r.id}
          {...(openId === r.id && landing ? { landing } : {})}
          onToggle={() => setOpenId(openId === r.id ? undefined : r.id)}
          onToggleRead={() => void setRead([r.id], r.read === false)}
          canDelete={canDeleteSession(r, dm, devBuilds)}
          onRemoved={() => removed(r.id)}
        />
      ))}
    </div>
  );
}

function SearchBox({
  onOpen,
  known,
}: {
  onOpen: (hit: SearchHit) => void;
  /** The sessions in the list: a hit for one that is gone (deleted, or past retention) cannot be opened. */
  known: ReadonlySet<string>;
}) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<SearchHit[]>();
  const [error, setError] = useState<string>();

  // Searches as you type (after a short pause), and on Enter; an empty box clears the results.
  async function run(query: string) {
    if (query.trim().length < 2) return;
    try {
      setError(undefined);
      setHits(shownHits((await recordsSearch(query)).hits));
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }
  useEffect(() => {
    if (text.trim().length < 2) return;
    const t = setTimeout(() => void run(text), 400);
    return () => clearTimeout(t);
  }, [text]);

  return (
    <div className="vtt-sessions">
      <form
        className="vtt-form-row"
        onSubmit={(e) => {
          e.preventDefault();
          void run(text);
        }}
      >
        <Search size={14} aria-hidden />
        <TextField.Root
          size="1"
          style={{ flex: 1, minWidth: 140 }}
          aria-label="Search the history"
          placeholder="Search the tales…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value === '') setHits(undefined);
          }}
        />
      </form>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {hits && hits.length === 0 && <span className="vtt-muted">Nothing matched.</span>}
      {hits?.map((h, i) => (
        <button
          key={`${h.recordingId}-${i}`}
          type="button"
          className="vtt-hit"
          onClick={() => {
            if (known.has(h.recordingId)) {
              setError(undefined);
              onOpen(h);
            } else setError('That session is no longer there.');
          }}
        >
          {(h.title || h.startedAt) && <b>{h.title ?? (h.startedAt ? dateOf(h.startedAt) : '')}</b>}
          <span className="vtt-muted">
            {h.source === 'summary'
              ? summaryLabel(h.kind ?? 'session')
              : `${h.speakerName ?? 'Someone'}${h.source === 'chat' ? ' (typed)' : ''}${h.atMs !== undefined ? ` at ${clock(h.atMs)}` : ''}`}
          </span>
          <Snippet snippet={h.snippet} />
        </button>
      ))}
    </div>
  );
}

/** A search hit's text as Markdown (cut cleanly), with the words that matched marked. */
function Snippet({ snippet }: { snippet: string }) {
  const { text, marks } = snippetMarkdown(snippet);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const seen = new Set<string>();
    for (const m of marks) {
      if (seen.has(m.toLowerCase()) || !root.current) continue;
      seen.add(m.toLowerCase());
      markFirst(root.current, m);
    }
  }, [text]);
  return (
    <span ref={root}>
      <MarkdownView text={text} />
    </span>
  );
}

function Recording({
  item,
  dm,
  transcript,
  open,
  landing,
  onToggle,
  onToggleRead,
  canDelete,
  onRemoved,
}: {
  item: RecordingItem;
  dm: boolean;
  transcript: boolean;
  open: boolean;
  /** Set when a search result opened this session: the tab to open on and the words to mark. */
  landing?: { tab: HistoryTabId; mark: string; seq: number };
  onToggle: () => void;
  onToggleRead: () => void;
  canDelete: boolean;
  onRemoved: () => void;
}) {
  const heading = sessionHeading(item, dateOf(item.startedAt));
  return (
    <section className="vtt-session">
      <div className="vtt-session-top">
        {item.read !== undefined && (
          <ToolButton
            label={item.read ? 'Mark as unread' : 'Mark as read'}
            className="vtt-read-dot"
            onClick={onToggleRead}
          >
            <Circle size={10} fill={item.read ? 'none' : 'currentColor'} />
          </ToolButton>
        )}
        <button type="button" className="vtt-char-head" aria-expanded={open} onClick={onToggle}>
          <span className="vtt-char-text">
            <b>{heading.heading}</b>
            <span className="vtt-muted">
              {heading.date ? `${heading.date} · ` : ''}
              {durationLabel(item.startedAt, item.stoppedAt)}
              {item.summaries.length === 0 && item.status !== 'processed'
                ? ` · ${statusWord(item.status)}`
                : ''}
              {item.summaries.length > 0 ? ` · ${summaryBlurb(item.summaries)}` : ''}
              {dm && item.audio === 'purged' ? ' · audio deleted' : ''}
            </span>
          </span>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        {canDelete && <SessionDelete id={item.id} onRemoved={onRemoved} />}
      </div>
      {open && (
        <Detail
          key={landing?.seq ?? 0}
          id={item.id}
          canReadTranscript={transcript}
          {...(landing ? { initialTab: landing.tab, mark: landing.mark } : {})}
        />
      )}
      {open && audioDeletionNote(item, dm) && (
        <span className="vtt-warning" role="status">
          {audioDeletionNote(item, dm)}
        </span>
      )}
    </section>
  );
}

function Detail({
  id,
  canReadTranscript,
  initialTab,
  mark,
}: {
  id: string;
  canReadTranscript: boolean;
  /** Opened from a search result: the tab it belongs to, and the words to mark there. */
  initialTab?: HistoryTabId;
  mark?: string;
}) {
  const { summaries, error } = useRecordingSummaries(id);
  // The tab being read, so the pop-out window opens on the same part.
  const [tab, setTab] = useState<HistoryTabId>(initialTab ?? 'tale');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!summaries || !mark || !root.current) return;
    markFirst(root.current, mark)?.scrollIntoView({ block: 'center' });
  }, [summaries, mark]);

  return (
    <div className="vtt-sessions" ref={root}>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {summaries?.length === 0 && (
        <span className="vtt-muted">No summary yet: it appears once processing finishes.</span>
      )}
      {summaries && (
        <SessionTabs
          summaries={summaries}
          {...(initialTab ? { initialTab } : {})}
          onTabChange={setTab}
          onPopout={() => void sessionViewOpen(id, tab).catch(console.error)}
          transcript={canReadTranscript ? <TranscriptTab id={id} /> : undefined}
        />
      )}
    </div>
  );
}

/** The raw transcript, loaded when its tab is opened (the DM's, and only with "Include dev builds" on). */
function TranscriptTab({ id }: { id: string }) {
  const [rows, setRows] = useState<TranscriptRow[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    campaignApi<{ utterances: Utterance[]; markers?: SceneMarker[] }>(
      'GET',
      `recordings/${id}/transcript`,
    ).then(
      (d) => !cancelled && setRows(transcriptRows(d.utterances, d.markers)),
      (e: unknown) => !cancelled && setError(accountErrorMessage(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (error) {
    return (
      <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
        {error}
      </div>
    );
  }
  if (!rows) return <span className="vtt-muted">Loading the transcript…</span>;
  return (
    <div className="vtt-transcript">
      {rows.length === 0 && <span className="vtt-muted">No transcript yet.</span>}
      {rows.map((row, i) =>
        row.kind === 'scene' ? (
          <p key={i} className="vtt-muted" style={{ borderBlockStart: '1px solid currentColor' }}>
            {clock(row.atMs)} · <b>Scene: {row.name}</b>
          </p>
        ) : (
          <p key={i}>
            <span className="vtt-muted">{clock(row.line.startMs)}</span>{' '}
            <b>{speakerName(row.line.speaker)}</b>
            {row.line.typed ? <span className="vtt-muted"> (typed)</span> : null} {row.line.text}
          </p>
        ),
      )}
    </div>
  );
}
