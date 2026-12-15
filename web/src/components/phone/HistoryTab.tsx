import {
  Badge,
  Button,
  Callout,
  Card,
  Flex,
  Heading,
  IconButton,
  Text,
  TextField,
} from '@radix-ui/themes';
import { Icon } from '@vtt-chat-app/ui-kit';
import {
  durationLabel,
  recordedAt,
  sessionCounts,
  sessionHeading,
  sessionStatus,
  type HistoryTabId,
} from '@vtt-chat-app/shared';
import { useEffect, useRef, useState } from 'react';

import { useLoad } from '../../hooks/useLoad.js';
import { useReadAfter } from '../../hooks/useReadAfter.js';
import { recordingTitle } from '../../lib/phone/format.js';
import { markFirst } from '../../lib/phone/highlight.js';
import { markSession, recording, recordings, searchHistory } from '../../lib/phone/phoneApi.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import { unreadCount } from '../../lib/phone/sessionReads.js';
import { hitLabel, snippetParts } from '../../lib/phone/search.js';
import type { RecordingItem, SearchHit } from '../../types/phone.js';
import { BackButton } from '../BackButton.js';
import { SessionTabs } from './SessionTabs.js';

/** Past sessions and their tales. The DM also sees the brief and the scribe's notes. */
export function HistoryTab({ campaignId }: { campaignId: string }) {
  const rev = usePhoneStore((s) => s.readsRev);
  const bumpReads = usePhoneStore((s) => s.bumpReads);
  const { data, error, loading, reload } = useLoad(
    () => recordings(campaignId),
    `${campaignId}:${rev}`,
  );
  const [open, setOpen] = useState<{
    item: RecordingItem;
    tab?: HistoryTabId;
    mark?: string;
  }>();
  const [searchNote, setSearchNote] = useState<string>();
  const list = [...(data ?? [])].sort((a, b) => b.startedAt - a.startedAt);
  const unread = unreadCount(list);

  /** Changes this person's read marks, then tells the list and the tab bar. */
  async function setRead(ids: string[], read: boolean) {
    await Promise.all(ids.map((id) => markSession(campaignId, id, read).catch(() => undefined)));
    reload();
    bumpReads();
  }
  // A session that stays open five seconds counts as read (only if it was not already).
  useReadAfter(open?.item.id, (id) => {
    if (list.find((r) => r.id === id)?.read === false) void setRead([id], true);
  });
  const current = open ? (list.find((r) => r.id === open.item.id) ?? open.item) : undefined;

  if (open && current) {
    return (
      <RecordingView
        item={current}
        campaignId={campaignId}
        {...(open.tab ? { initialTab: open.tab } : {})}
        {...(open.mark ? { mark: open.mark } : {})}
        onMarkUnread={() => void setRead([current.id], false)}
        onBack={() => setOpen(undefined)}
      />
    );
  }
  return (
    <Flex direction="column" gap="3" className="phone-pad">
      <Flex align="center" justify="between" className="phone-history-head">
        <Heading size="5">History</Heading>
        {unread > 0 && (
          <span className="phone-badged">
            <IconButton
              variant="soft"
              size="2"
              aria-label="Mark every session as read"
              title="Mark every session as read"
              onClick={() =>
                void setRead(
                  list.filter((r) => r.read === false).map((r) => r.id),
                  true,
                )
              }
            >
              <Icon name="mailOpen" size={18} />
            </IconButton>
            <Badge color="violet" variant="solid" radius="full" className="phone-badge">
              {unread}
            </Badge>
          </span>
        )}
      </Flex>
      <HistorySearch
        campaignId={campaignId}
        note={searchNote}
        onOpen={(hit) => {
          const found = list.find((r) => r.id === hit.recordingId);
          if (!found) return setSearchNote('That session is no longer there.');
          setSearchNote(undefined);
          const mark = snippetParts(hit.snippet).find((p) => p.mark)?.text;
          setOpen({ item: found, tab: hit.tab ?? 'tale', ...(mark ? { mark } : {}) });
        }}
      />
      {error && (
        <Callout.Root color="red">
          <Callout.Text>{error}</Callout.Text>
        </Callout.Root>
      )}
      {!loading && !error && list.length === 0 && (
        <Text color="gray">
          No recorded sessions yet. After a session is recorded, its summary appears here.
        </Text>
      )}
      {list.map((r) => (
        <SessionRow
          key={r.id}
          item={r}
          onOpen={() => setOpen({ item: r })}
          onToggleRead={() => void setRead([r.id], r.read === false)}
        />
      ))}
    </Flex>
  );
}

/**
 * One session: a bold title, when and how long, what the tale holds, and a one-word status pill (the desktop's list
 * reads the same way). The dot at its side is filled while it is unread; pressing it flips the mark.
 */
function SessionRow({
  item,
  onOpen,
  onToggleRead,
}: {
  item: RecordingItem;
  onOpen: () => void;
  onToggleRead: () => void;
}) {
  const when = recordedAt(item.startedAt);
  const { heading, date } = sessionHeading(item, when);
  const length = durationLabel(item.startedAt, item.stoppedAt);
  const counts = sessionCounts(item.summaries);
  const status = sessionStatus(item);
  return (
    <Flex align="center" gap="2" className="phone-session-row">
      {item.read !== undefined && (
        <button
          type="button"
          className="phone-read-dot"
          aria-label={item.read ? 'Mark as unread' : 'Mark as read'}
          data-read={item.read}
          onClick={onToggleRead}
        >
          <span aria-hidden />
        </button>
      )}
      <Card asChild size="2" style={{ flex: 1, minWidth: 0 }}>
        <button type="button" className="phone-card-button" onClick={onOpen}>
          <Flex justify="between" align="center" gap="3">
            <Flex direction="column" gap="1" style={{ minWidth: 0 }}>
              <Text size="3" weight="bold">
                {heading}
              </Text>
              <Text size="2" color="gray">
                {date ? `${date} · ` : ''}
                {length}
              </Text>
              {counts && (
                <Text size="2" color="gray">
                  {counts}
                </Text>
              )}
            </Flex>
            <Badge color={status.tone} className="phone-status-pill">
              {status.word}
            </Badge>
          </Flex>
        </button>
      </Card>
    </Flex>
  );
}

function RecordingView({
  item,
  campaignId,
  initialTab,
  mark,
  onMarkUnread,
  onBack,
}: {
  item: RecordingItem;
  campaignId: string;
  /** Opened from a search result: the tab it belongs to, and the words to mark there. */
  initialTab?: HistoryTabId;
  mark?: string;
  onMarkUnread: () => void;
  onBack: () => void;
}) {
  const detail = useLoad(() => recording(campaignId, item.id), item.id);
  const summaries = detail.data?.summaries ?? [];
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!detail.data || !mark || !body.current) return;
    markFirst(body.current, mark)?.scrollIntoView({ block: 'center' });
  }, [detail.data, mark]);
  return (
    <Flex direction="column" gap="3" className="phone-pad" ref={body}>
      <Flex align="center" gap="3">
        <BackButton onClick={onBack} />
        <Heading size="4" as="h2" style={{ flex: 1, minWidth: 0 }}>
          {recordingTitle(item.startedAt, item.stoppedAt)}
        </Heading>
        {item.read === true && (
          <Button variant="ghost" size="1" aria-label="Mark as unread" onClick={onMarkUnread}>
            Mark unread
          </Button>
        )}
      </Flex>
      {detail.error && (
        <Callout.Root color="red">
          <Callout.Text>{detail.error}</Callout.Text>
        </Callout.Root>
      )}
      {!detail.loading && !detail.error && summaries.length === 0 && (
        <Text color="gray">No summary yet. It appears here when it has been written.</Text>
      )}
      <SessionTabs summaries={summaries} {...(initialTab ? { initialTab } : {})} />
    </Flex>
  );
}

const MIN_QUERY = 2;
const TYPING_PAUSE_MS = 400;

/** A search box over the tales and summaries. Waits for a pause in typing before asking. */
function HistorySearch({
  campaignId,
  note,
  onOpen,
}: {
  campaignId: string;
  /** Set when a result could not be opened. */
  note: string | undefined;
  onOpen: (hit: SearchHit) => void;
}) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(t);
  }, [text]);
  const active = query.length >= MIN_QUERY;
  const hits = useLoad(
    () => (active ? searchHistory(campaignId, query) : Promise.resolve([])),
    `${campaignId}:${active ? query : ''}`,
  );
  return (
    <Flex direction="column" gap="2">
      <TextField.Root
        type="search"
        placeholder="Search the tales"
        aria-label="Search the history"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {note && (
        <Text color="red" role="alert">
          {note}
        </Text>
      )}
      {active && hits.error && <Text color="red">{hits.error}</Text>}
      {active && !hits.loading && !hits.error && (hits.data?.length ?? 0) === 0 && (
        <Text color="gray">Nothing found for “{query}”.</Text>
      )}
      {active &&
        (hits.data ?? []).map((h, i) => (
          <Card key={`${h.recordingId}:${i}`} asChild size="1">
            <button type="button" className="phone-card-button" onClick={() => onOpen(h)}>
              <Flex direction="column" gap="1">
                {h.title && (
                  <Text size="2" weight="medium">
                    {h.title}
                  </Text>
                )}
                <Text size="1" color="gray">
                  {hitLabel(h)}
                </Text>
                <Text size="2">
                  {snippetParts(h.snippet).map((p, j) =>
                    p.mark ? <mark key={j}>{p.text}</mark> : <span key={j}>{p.text}</span>,
                  )}
                </Text>
              </Flex>
            </button>
          </Card>
        ))}
    </Flex>
  );
}
