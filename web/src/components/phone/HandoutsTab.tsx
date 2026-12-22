import { Badge, Button, Callout, Card, Flex, Heading, Text } from '@radix-ui/themes';
import { newestFirst, plainPreview } from '@vtt-chat-app/shared';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useConfirmClick } from '../../hooks/useConfirmClick.js';
import { useIsDm } from '../../hooks/useIsDm.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useReadAfter } from '../../hooks/useReadAfter.js';
import { useReturnFocus } from '../../hooks/useReturnFocus.js';
import { ApiError } from '../../lib/api.js';
import { isUnreadHandout } from '../../lib/phone/handoutReads.js';
import { isShared } from '../../lib/phone/noteForm.js';
import {
  allTags,
  filtersFor,
  shareLabel,
  splitHandouts,
  type HandoutFilter,
} from '../../lib/phone/handoutList.js';
import { blobToDataUrl } from '../../lib/phone/dataUrl.js';
import {
  deleteHandout,
  handoutFile,
  handoutPreview,
  handouts,
  hideHandout,
  markHandout,
  showHandout,
} from '../../lib/phone/phoneApi.js';
import { renderFirstPage } from '../../lib/phone/pdfPreview.js';
import { usePhoneStore } from '../../lib/phone/phoneStore.js';
import type { HandoutItem } from '../../types/phone.js';
import { IconTool } from './IconTool.js';
import { LazyMarkdown } from './LazyMarkdown.js';
import { NewPicture } from './NewPicture.js';
import { NoteEditor } from './NoteEditor.js';
import { PictureViewer } from './PictureViewer.js';
import { BackButton } from '../BackButton.js';

const KIND_LABEL = { text: 'Note', image: 'Pictures', map: 'Map', pdf: 'PDF' } as const;

type View =
  | { page: 'list' }
  | { page: 'open'; id: string }
  | { page: 'write'; id?: string }
  | { page: 'picture' };

/** What the DM has shared with you. Tap one to read or look at it. The DM also writes and manages notes here. */
export function HandoutsTab({ campaignId }: { campaignId: string }) {
  const rev = usePhoneStore((s) => s.handoutsRev);
  const isDm = useIsDm(campaignId);
  const { data, error, loading, reload } = useLoad(
    () => handouts(campaignId),
    `${campaignId}:${rev}`,
  );
  // Opened from a chat card: that handout shows at once, and leaving it goes back to the chat, not the list.
  const focus = useRef(usePhoneStore.getState().handoutFocus);
  const setTab = usePhoneStore((s) => s.setTab);
  const bumpReads = usePhoneStore((s) => s.bumpReads);
  const [view, setView] = useState<View>(() =>
    focus.current ? { page: 'open', id: focus.current } : { page: 'list' },
  );
  const [notice, setNotice] = useState<string>();
  const [filter, setFilter] = useState<HandoutFilter>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const everything = useMemo(() => newestFirst(data ?? []), [data]);
  const groups = useMemo(
    () => splitHandouts(everything, { filter, tag, query: '' }),
    [everything, filter, tag],
  );
  const tags = useMemo(() => allTags(everything), [everything]);
  const open =
    (view.page === 'open' || view.page === 'write') && view.id
      ? data?.find((h) => h.id === view.id)
      : undefined;
  // A handout that stays open two seconds counts as read (a player's own mark; the DM keeps none).
  useReadAfter(
    view.page === 'open' && !isDm && open && isUnreadHandout(open) ? open.id : undefined,
    (id) => {
      void markHandout(campaignId, id, true)
        .catch(() => undefined)
        .then(() => {
          reload();
          bumpReads();
        });
    },
    2000,
  );
  useReturnFocus(view.page === 'list', 'new-note');
  /** Leave a handout: back to the chat when it was opened from there, else to the list. */
  const leave = () => {
    if (focus.current) {
      focus.current = undefined;
      setTab('chat');
    } else setView({ page: 'list' });
  };
  // The focus is for one visit: forget it when this tab goes away (or the chat takes over).
  useEffect(() => () => usePhoneStore.getState().clearHandoutFocus(), []);

  // Someone took the handout back (or deleted it) while it was open.
  useEffect(() => {
    if ((view.page === 'open' || view.page === 'write') && view.id && data && !open) {
      if (focus.current) {
        focus.current = undefined;
        setTab('chat');
        return;
      }
      setView({ page: 'list' });
      setNotice('That handout was taken back or removed.');
    }
  }, [view, data, open, setTab]);

  if (view.page === 'write' && isDm) {
    return (
      <NoteEditor
        campaignId={campaignId}
        {...(open ? { note: open } : {})}
        onCancel={() => setView(open ? { page: 'open', id: open.id } : { page: 'list' })}
        onDone={(saved) => {
          reload();
          setView(open && saved ? { page: 'open', id: open.id } : { page: 'list' });
        }}
      />
    );
  }
  if (view.page === 'picture' && isDm) {
    return (
      <NewPicture
        campaignId={campaignId}
        onCancel={() => setView({ page: 'list' })}
        onDone={() => {
          reload();
          setView({ page: 'list' });
        }}
      />
    );
  }
  if (view.page === 'open' && open) {
    return (
      <HandoutView
        item={open}
        campaignId={campaignId}
        isDm={isDm}
        onBack={leave}
        onEdit={() => setView({ page: 'write', id: open.id })}
        onChanged={reload}
        onDeleted={() => {
          setNotice(undefined);
          reload();
          leave();
        }}
      />
    );
  }
  const card = (h: HandoutItem) => (
    <Card key={h.id} asChild size="2">
      <button
        type="button"
        className="phone-card-button"
        onClick={() => {
          setNotice(undefined);
          setView({ page: 'open', id: h.id });
        }}
      >
        <Flex justify="between" align="center" gap="3">
          <Flex direction="column" gap="1" style={{ minWidth: 0 }}>
            <Text size="3" weight="medium">
              {!isDm && isUnreadHandout(h) && (
                <span className="phone-unread-dot" role="img" aria-label="Unread" />
              )}
              {h.title}
            </Text>
            {h.kind === 'text' && h.body && (
              <Text size="2" color="gray" className="phone-clamp">
                {plainPreview(h.body)}
              </Text>
            )}
            {(h.tags ?? []).length > 0 && (
              <Text size="1" color="gray">
                {(h.tags ?? []).map((t) => `#${t}`).join(' ')}
              </Text>
            )}
          </Flex>
          <Flex gap="1" align="center" wrap="wrap" justify="end">
            {h.welcome && <Badge color="violet">Welcome</Badge>}
            {h.pinned && <Badge color="gold">Pinned</Badge>}
            {(isDm || isShared(h)) && (
              <Badge color={isShared(h) ? 'green' : 'amber'}>{shareLabel(h, isDm)}</Badge>
            )}
            <Badge color="gray">{KIND_LABEL[h.kind]}</Badge>
          </Flex>
        </Flex>
      </button>
    </Card>
  );
  return (
    <Flex direction="column" gap="3" className="phone-pad">
      <div className="phone-head-row">
        <Heading size="5">Handouts</Heading>
        {isDm && (
          <Flex gap="2" align="center">
            <IconTool
              label="New picture"
              icon="imagePlus"
              onClick={() => {
                setNotice(undefined);
                setView({ page: 'picture' });
              }}
            />
            <IconTool
              label="New note"
              icon="plus"
              data-focus="new-note"
              onClick={() => {
                setNotice(undefined);
                setView({ page: 'write' });
              }}
            />
          </Flex>
        )}
      </div>
      {notice && (
        <Callout.Root color="gray" role="status">
          <Callout.Text>{notice}</Callout.Text>
        </Callout.Root>
      )}
      {error && (
        <Callout.Root color="red">
          <Callout.Text>{error}</Callout.Text>
        </Callout.Root>
      )}
      {!loading && !error && (data?.length ?? 0) === 0 && (
        <Text color="gray">
          {isDm
            ? 'No handouts yet. Tap + to write a note.'
            : 'Nothing shared yet. Handouts the DM shows you appear here.'}
        </Text>
      )}
      {(data?.length ?? 0) > 0 && (
        <Flex gap="2" wrap="wrap" role="group" aria-label="Filter handouts">
          {filtersFor(isDm).map((f) => (
            <Button
              key={f}
              size="1"
              variant={filter === f ? 'solid' : 'soft'}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : f[0]!.toUpperCase() + f.slice(1)}
            </Button>
          ))}
          {tags.map((t) => (
            <Button
              key={t}
              size="1"
              variant={tag === t ? 'solid' : 'outline'}
              aria-pressed={tag === t}
              onClick={() => setTag(tag === t ? null : t)}
            >
              #{t}
            </Button>
          ))}
        </Flex>
      )}
      {[...groups.pinned, ...groups.rest].map(card)}
      {groups.archived.length > 0 && (
        <>
          <Button
            variant="ghost"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((v) => !v)}
          >
            Archived ({groups.archived.length})
          </Button>
          {showArchived && groups.archived.map(card)}
        </>
      )}
    </Flex>
  );
}

function HandoutView({
  item,
  campaignId,
  isDm,
  onBack,
  onEdit,
  onChanged,
  onDeleted,
}: {
  item: HandoutItem;
  campaignId: string;
  isDm: boolean;
  onBack: () => void;
  onEdit: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const shared = isShared(item);
  async function run(call: () => Promise<unknown>, after: () => void) {
    setBusy(true);
    setError(undefined);
    try {
      await call();
      after();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }
  const remove = useConfirmClick(() => run(() => deleteHandout(campaignId, item.id), onDeleted));
  return (
    <Flex direction="column" gap="3" className="phone-pad">
      <Flex align="center" gap="3">
        <BackButton onClick={onBack} />
        <Heading size="5" as="h2" style={{ flex: 1, minWidth: 0 }}>
          {item.title}
        </Heading>
        {isDm && (
          <Flex gap="2" align="center" className="phone-actions" style={{ flex: 'none' }}>
            <IconTool
              label={shared ? 'Hide it from the players' : 'Show it to all players'}
              icon={shared ? 'eyeOff' : 'eye'}
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    shared ? hideHandout(campaignId, item.id) : showHandout(campaignId, item.id),
                  onChanged,
                )
              }
            />
            {item.kind === 'text' && (
              <IconTool label="Edit this note" icon="pencil" onClick={onEdit} />
            )}
            <IconTool
              label={remove.armed ? 'Press again to delete it for good' : 'Delete this handout'}
              icon="trash"
              {...(remove.armed ? { text: 'Press again' } : {})}
              danger
              disabled={busy}
              onClick={remove.press}
            />
          </Flex>
        )}
      </Flex>
      {isDm && (
        <Badge color={shared ? 'green' : 'amber'} style={{ alignSelf: 'flex-start' }}>
          {shared ? 'Shown to players' : 'Draft: only you see it'}
        </Badge>
      )}
      {error && (
        <Text size="2" color="red" role="alert">
          {error}
        </Text>
      )}
      {item.kind === 'text' && item.body && (
        <div className="vtt-narrative">
          <LazyMarkdown text={item.body} rich />
        </div>
      )}
      {(item.kind === 'image' || item.kind === 'map') && (
        <Pictures item={item} campaignId={campaignId} />
      )}
      {item.kind === 'pdf' && <PdfLink item={item} campaignId={campaignId} />}
      {item.kind !== 'text' && item.body && <Text size="2">{item.body}</Text>}
    </Flex>
  );
}

function Pictures({ item, campaignId }: { item: HandoutItem; campaignId: string }) {
  const [urls, setUrls] = useState<(string | undefined)[]>([]);
  const [error, setError] = useState<string>();
  const [viewing, setViewing] = useState<number>();
  // The whole pictures, fetched only when one is opened, so a map still zooms sharply.
  const [fulls, setFulls] = useState<string[]>();
  const [opening, setOpening] = useState(false);
  const count = Math.max(1, item.fileCount);
  async function open(index: number) {
    if (opening) return;
    setOpening(true);
    setError(undefined);
    try {
      const all =
        fulls ??
        (await Promise.all(
          Array.from({ length: count }, (_, i) =>
            handoutFile(campaignId, item.id, i).then(blobToDataUrl),
          ),
        ));
      setFulls(all);
      setViewing(index);
    } catch {
      setError('Could not open that picture.');
    } finally {
      setOpening(false);
    }
  }
  useEffect(() => {
    let current = true;
    setUrls([]);
    setFulls(undefined);
    setViewing(undefined);
    for (let i = 0; i < Math.max(1, item.fileCount); i += 1) {
      handoutPreview(campaignId, item.id, i)
        .then(blobToDataUrl)
        .then((url) => {
          if (current) setUrls((all) => Object.assign([...all], { [i]: url }));
        })
        .catch(() => current && setError('Could not load that picture.'));
    }
    return () => {
      current = false;
    };
  }, [item.id, item.fileCount, campaignId]);
  return (
    <Flex direction="column" gap="3">
      {Array.from({ length: Math.max(1, item.fileCount) }, (_, i) =>
        urls[i] ? (
          <button
            key={i}
            type="button"
            className="phone-picture-button"
            aria-label={`Open picture ${i + 1} full screen`}
            aria-busy={opening}
            onClick={() => void open(i)}
          >
            <img src={urls[i]} alt={`${item.title}, picture ${i + 1}`} className="phone-picture" />
          </button>
        ) : (
          <div key={i} className="phone-picture phone-picture-loading" aria-busy />
        ),
      )}
      {error && (
        <Text size="2" color="red" role="alert">
          {error}
        </Text>
      )}
      {viewing !== undefined && fulls && (
        <PictureViewer
          urls={fulls}
          title={item.title}
          start={viewing}
          onClose={() => setViewing(undefined)}
        />
      )}
    </Flex>
  );
}

/**
 * A PDF handout: a picture of its first page (tap it), and a button. Either opens the whole PDF in the phone's own
 * viewer: fetch it with the sign-in, then open the result in a new tab. If the picture cannot be drawn, only the
 * button shows.
 */
function PdfLink({ item, campaignId }: { item: HandoutItem; campaignId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [preview, setPreview] = useState<{ height: number } | 'none' | undefined>();
  const blobRef = useRef<Blob | undefined>(undefined);
  const canvas = useRef<HTMLCanvasElement>(null);
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const blob = await handoutFile(campaignId, item.id, 0);
      blobRef.current = blob;
      const el = canvas.current;
      const width = Math.min(holder.current?.clientWidth ?? 320, 560);
      if (!el || width < 50) throw new Error('no room');
      const height = await renderFirstPage(blob, el, width);
      if (live) setPreview({ height });
    })().catch(() => live && setPreview('none'));
    return () => {
      live = false;
    };
  }, [campaignId, item.id]);

  async function open() {
    setBusy(true);
    setError(undefined);
    try {
      const blob = blobRef.current ?? (await handoutFile(campaignId, item.id, 0));
      const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError('Could not open that PDF.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Flex direction="column" gap="2" align="start" style={{ width: '100%' }}>
      <div ref={holder} style={{ width: '100%' }}>
        <button
          type="button"
          className="phone-pdf-preview"
          hidden={preview === undefined || preview === 'none'}
          aria-label="Open the PDF (a picture of its first page)"
          onClick={() => void open()}
        >
          <canvas
            ref={canvas}
            style={preview && preview !== 'none' ? { height: preview.height } : undefined}
          />
        </button>
      </div>
      <Button size="3" loading={busy} style={{ width: '100%' }} onClick={() => void open()}>
        Open the PDF
      </Button>
      {error && (
        <Text size="2" color="red" role="alert">
          {error}
        </Text>
      )}
    </Flex>
  );
}
