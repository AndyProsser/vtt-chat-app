import { DropdownMenu, Popover, TextArea, TextField, Tooltip } from '@radix-ui/themes';
import {
  ClipboardPaste,
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  FileText,
  ImagePlus,
  ExternalLink,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { MAX_HANDOUT_IMAGES, newestFirst } from '@vtt-chat-app/shared';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useAccount } from '../hooks/useAccount.js';
import { useCampaignQuery } from '../hooks/useCampaignQuery.js';
import { useSeenFor } from '../hooks/useSeenFor.js';
import { useTableFeed } from '../hooks/useTableFeed.js';
import { useHandoutReads } from '../lib/handoutReadStore.js';
import { handoutThumbnail } from '../lib/handoutPicture.js';
import {
  allTags,
  filtersFor,
  parseTags,
  splitHandouts,
  type HandoutFilter,
} from '../lib/handoutList.js';
import {
  canCreateHandout,
  fileFromBase64,
  fileToBase64,
  imageFromClipboard,
  pastedTitle,
  type NewHandoutMode,
  removalWarning,
} from '../lib/handoutTools.js';
import { HeaderActions } from './HeaderActions.js';
import { isDm } from '../lib/tableModel.js';
import { useTableStore } from '../lib/tableStore.js';
import {
  accountErrorMessage,
  campaignApi,
  clipboardPicture,
  handoutAddImage,
  handoutUpload,
  handoutViewOpen,
} from '../lib/tauriBridge.js';
import type { Handout, Member } from '../types/index.js';
import { useInView } from '../hooks/useInView.js';
import { PictureEditor } from './HandoutViewer.js';
import { MarkdownEditor } from './MarkdownEditor.js';
import { MarkdownView } from './MarkdownView.js';
import { ShareButton } from './ShareButton.js';
import { ToolButton } from './ToolButton.js';
import { EmptyState } from './EmptyState.js';

/** A handout that has stayed in view this long counts as read: a glance while scrolling does not. */
const READ_HANDOUT_AFTER_MS = 2000;

/** The first picture of a handout, small, in the handouts list (the viewer window flips and zooms). */
function Picture({ id, title, count }: { id: string; title: string; count: number }) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  // Fetched only once it scrolls near the screen: a long list no longer pulls every picture at full size at once.
  const { ref, seen } = useInView<HTMLSpanElement>();
  useEffect(() => {
    if (!seen) return;
    let cancelled = false;
    // A small copy: the list never holds whole map files (the viewer window fetches the full picture).
    handoutThumbnail(id).then(
      (s) => !cancelled && setSrc(s),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [id, seen]);
  if (failed) return <span className="vtt-muted">Could not load the picture.</span>;
  return src ? (
    <img
      src={src}
      alt={count > 1 ? `${title}, first of ${count} pictures` : title}
      className="vtt-handout-img"
    />
  ) : (
    <span ref={ref} className="vtt-handout-img-pending" aria-hidden />
  );
}

function Item({
  h,
  dm,
  players,
  remove,
  save,
  mark,
  setRead,
  changed,
  onError,
}: {
  h: Handout;
  dm: boolean;
  /** The other players at the table, for the DM's share menu. */
  players: Member[];
  remove: (h: Handout) => void;
  /** Saves an edited note; resolves when done (the panel reports a failure itself). */
  save: (h: Handout, edit: { title: string; text: string; tags: string[] }) => Promise<boolean>;
  /** This person's own pin or archive. */
  mark: (h: Handout, change: { pinned?: boolean; archived?: boolean }) => void;
  /** This player marks it read or unread (the DM keeps no read state). */
  setRead: (h: Handout, read: boolean) => void;
  /** Called after a picture was added, moved or removed, so the list shows the new set. */
  changed: () => void;
  /** Called with a problem to show above the list. */
  onError: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(h.title);
  const [text, setText] = useState(h.body ?? '');
  const [tagText, setTagText] = useState('');
  const [saving, setSaving] = useState(false);
  // Bumped when the pictures change, so the small preview in the list is fetched again.
  const [pictureVersion, setPictureVersion] = useState(0);
  const warning = removalWarning(h);
  // Seen for two seconds counts as read: a glance while scrolling does not (the same idea as History's five).
  const seen = useSeenFor<HTMLElement>(
    () => setRead(h, true),
    READ_HANDOUT_AFTER_MS,
    !dm && h.read === false,
  );
  if (editing) {
    return (
      <article className="vtt-session">
        <TextField.Root
          size="1"
          aria-label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {h.kind === 'text' ? (
          <MarkdownEditor value={text} onChange={setText} rich />
        ) : (
          <TextArea
            spellCheck
            size="1"
            aria-label="Caption"
            placeholder="A line or two to go with it (optional)"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
        <TextField.Root
          size="1"
          aria-label="Tags"
          placeholder="#tags, to find it again (optional)"
          value={tagText}
          onChange={(e) => setTagText(e.target.value)}
        />
        {(h.kind === 'image' || h.kind === 'map') && (
          <PictureEditor
            handout={h}
            onChanged={() => {
              setPictureVersion((v) => v + 1);
              changed();
            }}
            onError={onError}
          />
        )}
        <span className="vtt-form-row">
          <ToolButton
            label="Save the changes"
            text="Save"
            disabled={saving || title.trim() === ''}
            onClick={() => {
              setSaving(true);
              void save(h, { title: title.trim(), text, tags: parseTags(tagText) }).then((ok) => {
                setSaving(false);
                if (ok) setEditing(false);
              });
            }}
          >
            <Check size={14} />
          </ToolButton>
          <ToolButton label="Discard the changes" onClick={() => setEditing(false)}>
            <X size={14} />
          </ToolButton>
        </span>
      </article>
    );
  }
  return (
    <article
      ref={seen}
      className="vtt-session"
      data-pinned={h.pinned ? 'true' : undefined}
      data-unread={!dm && h.read === false ? 'true' : undefined}
    >
      {h.pinned && !(h.welcome && !dm) && (
        <button
          type="button"
          className="vtt-pin-badge"
          aria-label="Unpin this handout"
          title="Pinned: click to unpin"
          onClick={() => mark(h, { pinned: false })}
        >
          <Pin size={11} />
        </button>
      )}
      <div className="vtt-session-head">
        {!dm && h.read !== undefined && (
          <ToolButton
            label={h.read ? 'Mark as unread' : 'Mark as read'}
            className="vtt-read-dot"
            onClick={() => setRead(h, !h.read)}
          >
            <Circle size={10} fill={h.read ? 'none' : 'currentColor'} />
          </ToolButton>
        )}
        <b className="vtt-session-title" title={h.title}>
          {h.kind === 'text' ? <FileText size={14} style={{ verticalAlign: '-2px' }} /> : null}
          {h.kind === 'pdf' ? <Paperclip size={14} style={{ verticalAlign: '-2px' }} /> : null}{' '}
          {h.title}
          {h.welcome && (
            <span className="vtt-welcome-badge" title="The welcome: every player has it, pinned">
              Welcome
            </span>
          )}
          {h.fileCount > 1 ? ` (${h.fileCount} pictures)` : ''}
        </b>
        <span className="vtt-form-row">
          <ShareButton
            handout={h}
            players={players}
            isDm={dm}
            onChanged={changed}
            onError={onError}
          />
          <ToolButton
            label="Open it in its own window"
            onClick={() => void handoutViewOpen(h.id).catch(console.error)}
          >
            <ExternalLink size={14} />
          </ToolButton>
          <DropdownMenu.Root>
            <Tooltip content="More actions">
              <DropdownMenu.Trigger>
                <button type="button" className="vtt-tool" aria-label="More actions">
                  <MoreHorizontal size={14} />
                </button>
              </DropdownMenu.Trigger>
            </Tooltip>
            <DropdownMenu.Content size="1" align="end">
              {dm && (
                <DropdownMenu.Item
                  onSelect={() => {
                    setTitle(h.title);
                    setText(h.body ?? '');
                    setTagText((h.tags ?? []).map((t) => `#${t}`).join(' '));
                    setEditing(true);
                  }}
                >
                  <Pencil size={14} /> Edit
                </DropdownMenu.Item>
              )}
              {/* Nobody but the DM can put the welcome away: for a player it is always pinned and never archived. */}
              {(dm || !h.welcome) && (
                <>
                  <DropdownMenu.Item onSelect={() => mark(h, { pinned: !h.pinned })}>
                    {h.pinned ? <PinOff size={14} /> : <Pin size={14} />}{' '}
                    {h.pinned ? 'Unpin' : 'Pin'}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => mark(h, { archived: !h.archived })}>
                    {h.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}{' '}
                    {h.archived ? 'Unarchive' : 'Archive'}
                  </DropdownMenu.Item>
                </>
              )}
              {dm && (
                <>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item color="red" onSelect={() => setConfirming(true)}>
                    <Trash2 size={14} /> Delete
                  </DropdownMenu.Item>
                </>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </span>
      </div>
      {(h.tags ?? []).length > 0 && (
        <span className="vtt-tags">
          {(h.tags ?? []).map((t) => (
            <span key={t} className="vtt-tag">
              #{t}
            </span>
          ))}
        </span>
      )}
      {confirming && (
        <div className="vtt-warning" role="alert">
          <span>{warning ?? 'Remove this handout? Only you have seen it.'}</span>
          <span className="vtt-form-row">
            <ToolButton label="Yes, remove it" danger text="Remove" onClick={() => remove(h)}>
              <Trash2 size={14} />
            </ToolButton>
            <ToolButton label="Keep it" onClick={() => setConfirming(false)}>
              <X size={14} />
            </ToolButton>
          </span>
        </div>
      )}
      {h.kind === 'text' && h.body && (
        <div className="vtt-narrative">
          <MarkdownView text={h.body} rich />
        </div>
      )}
      {h.body && h.kind !== 'text' && <p className="vtt-viewer-caption">{h.body}</p>}
      {(h.kind === 'image' || h.kind === 'map') && h.hasFile && (
        <Picture key={pictureVersion} id={h.id} title={h.title} count={h.fileCount} />
      )}
      {h.kind === 'pdf' && (
        <span className="vtt-muted">
          <Paperclip size={12} style={{ verticalAlign: '-1px' }} /> A PDF: open it from its card in
          chat, or with the open button above.
        </span>
      )}
    </article>
  );
}

/** The DM's way to make a handout: a note, a set of pictures (up to twelve), or one PDF, each with a title. */
function NewHandout({ onDone, onError }: { onDone: () => void; onError: (m: string) => void }) {
  const [mode, setMode] = useState<NewHandoutMode>('note');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [caption, setCaption] = useState('');
  const [pictures, setPictures] = useState<File[]>([]);
  const [pdf, setPdf] = useState<File>();
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const pdfChooser = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = pictures.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [pictures]);

  function takePictures(files: File[]) {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) return;
    setMode('pictures');
    setPictures((old) => [...old, ...images].slice(0, MAX_HANDOUT_IMAGES));
    setTitle((t) => t || pastedTitle(new Date()));
  }

  /** Reads the picture straight from the system clipboard (the webview's own paste is unreliable for images). */
  async function pasteFromClipboard(quiet = false) {
    try {
      const png = await clipboardPicture();
      if (png) takePictures([fileFromBase64(png, 'image/png', 'pasted.png')]);
      else if (!quiet) onError('There is no picture on the clipboard.');
    } catch (e) {
      if (!quiet) onError(accountErrorMessage(e));
    }
  }

  // Ctrl+V anywhere in the window: use the webview's paste if it carries a picture, else ask Rust.
  useEffect(() => {
    let handled = false;
    const onPaste = (e: ClipboardEvent) => {
      const file = imageFromClipboard(e.clipboardData?.items ?? [], e.clipboardData?.files);
      if (file) {
        handled = true;
        takePictures([file]);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'v') return;
      handled = false;
      window.setTimeout(() => {
        if (!handled) void pasteFromClipboard(true);
      }, 150);
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('keydown', onKey);
    };
    // `takePictures` and `pasteFromClipboard` only set state; the listeners must not be rebuilt on every keystroke.
  }, []);

  async function create() {
    setBusy(true);
    try {
      if (mode === 'note') {
        await campaignApi('POST', 'handouts', { title: title.trim(), text });
      } else {
        const files = mode === 'pdf' ? (pdf ? [pdf] : []) : pictures;
        const [first, ...rest] = files;
        if (!first) return;
        const made = await handoutUpload(
          title.trim(),
          mode === 'pdf' ? 'pdf' : 'image',
          first.name || 'upload',
          await fileToBase64(first),
        );
        const id = made.handout.id;
        let added = 1;
        try {
          for (const file of rest) {
            await handoutAddImage(id, file.name || 'upload', await fileToBase64(file));
            added += 1;
          }
          if (caption.trim() !== '') {
            await campaignApi('PATCH', `handouts/${id}`, { text: caption.trim() });
          }
        } catch (e) {
          onError(
            `Added ${added} of ${files.length} pictures (the handout is saved as a draft): ${accountErrorMessage(e)}`,
          );
          onDone();
          return;
        }
      }
      setTitle('');
      setText('');
      setCaption('');
      setPictures([]);
      setPdf(undefined);
      onDone();
    } catch (e) {
      onError(accountErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const ready = canCreateHandout({
    mode,
    title,
    text,
    pictures: pictures.length,
    hasPdf: pdf !== undefined,
  });
  return (
    <section
      className="vtt-workbench"
      aria-label="New handout"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files];
        if (files.some((f) => f.type.startsWith('image/'))) {
          e.preventDefault();
          takePictures(files);
        }
      }}
    >
      <div className="vtt-form-row">
        <ToolButton
          label="A written note (Markdown)"
          pressed={mode === 'note'}
          onClick={() => setMode('note')}
        >
          <FileText size={14} />
        </ToolButton>
        <ToolButton
          label="Pictures or maps (up to twelve): paste, drop, or choose files"
          pressed={mode === 'pictures'}
          onClick={() => setMode('pictures')}
        >
          <ImagePlus size={14} />
        </ToolButton>
        <ToolButton label="A PDF document" pressed={mode === 'pdf'} onClick={() => setMode('pdf')}>
          <Paperclip size={14} />
        </ToolButton>
        <TextField.Root
          size="1"
          style={{ flex: 1, minWidth: 120 }}
          aria-label="Title"
          placeholder="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      {mode === 'note' && <MarkdownEditor value={text} onChange={setText} rich />}
      {mode !== 'note' && (
        <TextField.Root
          size="1"
          aria-label="Caption"
          placeholder="A line to go with it (optional)"
          maxLength={300}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
      )}
      {mode === 'pictures' && (
        <div className="vtt-dropzone">
          {previews.length > 0 ? (
            <div className="vtt-thumbs">
              {previews.map((src, i) => (
                <span key={src} className="vtt-thumb">
                  <img src={src} alt={`Picture ${i + 1}`} />
                  <button
                    type="button"
                    aria-label={`Remove picture ${i + 1}`}
                    onClick={() => setPictures((old) => old.filter((_, j) => j !== i))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <span className="vtt-muted">
              Paste pictures here (Ctrl+V), drop them, or choose files.
            </span>
          )}
          <input
            ref={chooser}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/gif,image/webp"
            hidden
            onChange={(e) => {
              takePictures([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <div className="vtt-form-row">
            <ToolButton
              label="Paste a picture from the clipboard"
              text="Paste"
              disabled={pictures.length >= MAX_HANDOUT_IMAGES}
              onClick={() => void pasteFromClipboard()}
            >
              <ClipboardPaste size={14} />
            </ToolButton>
            <ToolButton
              label="Choose files"
              disabled={pictures.length >= MAX_HANDOUT_IMAGES}
              onClick={() => chooser.current?.click()}
            >
              <ImagePlus size={14} />
            </ToolButton>
            {pictures.length > 0 && (
              <span className="vtt-muted">
                {pictures.length} of {MAX_HANDOUT_IMAGES}
              </span>
            )}
          </div>
        </div>
      )}
      {mode === 'pdf' && (
        <div className="vtt-dropzone">
          <span className="vtt-muted">{pdf ? pdf.name : 'Choose a PDF (10 MB at most).'}</span>
          <input
            ref={pdfChooser}
            type="file"
            accept="application/pdf"
            hidden
            onChange={(e) => {
              setPdf(e.target.files?.[0]);
              setTitle((t) => t || e.target.files?.[0]?.name.replace(/\.pdf$/i, '') || '');
              e.target.value = '';
            }}
          />
          <div className="vtt-form-row">
            <ToolButton label="Choose a PDF" onClick={() => pdfChooser.current?.click()}>
              <Paperclip size={14} />
            </ToolButton>
          </div>
        </div>
      )}
      <div className="vtt-form-row">
        <ToolButton
          label="Add the handout (only you can see it until you show it)"
          disabled={!ready || busy}
          text="Add"
          onClick={() => void create()}
        >
          <Plus size={14} />
        </ToolButton>
      </div>
    </section>
  );
}

export function HandoutsPanel({ embedded = false }: { embedded?: boolean }) {
  useTableFeed(!embedded);
  const { status } = useAccount();
  const members = useTableStore((s) => s.members);
  const dm = isDm(members, status?.userId ?? null);
  const { data, error, reload } = useCampaignQuery<{ handouts: Handout[] }>('handouts', [
    'handout.',
  ]);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState<string>();
  const [adding, setAdding] = useState(false);
  const players = useMemo(() => members.filter((m) => m.role !== 'dm'), [members]);
  const [filter, setFilter] = useState<HandoutFilter>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const bumpReads = useHandoutReads((s) => s.bump);
  const everything = useMemo(() => newestFirst(data?.handouts ?? []), [data]);
  const groups = useMemo(
    () => splitHandouts(everything, { filter, tag, query }),
    [everything, filter, tag, query],
  );
  const tags = useMemo(() => allTags(everything), [everything]);
  const nothingShown = groups.pinned.length + groups.rest.length + groups.archived.length === 0;

  async function remove(h: Handout) {
    try {
      setActionError(undefined);
      await campaignApi('DELETE', `handouts/${h.id}`);
      reload();
    } catch (e) {
      setActionError(accountErrorMessage(e));
    }
  }

  async function mark(h: Handout, change: { pinned?: boolean; archived?: boolean }) {
    try {
      setActionError(undefined);
      await campaignApi('PUT', `handouts/${h.id}/me`, change);
      reload();
    } catch (e) {
      setActionError(accountErrorMessage(e));
    }
  }

  /** Marks a handout read or unread for this player, then shows the truth (and tells the Handouts icon). */
  async function setRead(h: Handout, read: boolean) {
    try {
      await campaignApi('POST', `handouts/${h.id}/${read ? 'read' : 'unread'}`);
    } catch {
      /* the list below shows the truth either way */
    }
    reload();
    bumpReads();
  }

  async function save(
    h: Handout,
    edit: { title: string; text: string; tags: string[] },
  ): Promise<boolean> {
    try {
      setActionError(undefined);
      await campaignApi('PATCH', `handouts/${h.id}`, edit);
      reload();
      return true;
    } catch (e) {
      setActionError(accountErrorMessage(e));
      return false;
    }
  }

  const problem = error ?? actionError;
  return (
    <div className="vtt-sessions">
      <div className="vtt-panel-head">
        {!embedded && <h2 className="vtt-head vtt-panel-title">Handouts</h2>}
        <HeaderActions>
          {dm && (
            <Popover.Root open={adding} onOpenChange={setAdding}>
              <Popover.Trigger>
                <ToolButton label="Add a handout">
                  <Plus size={14} />
                </ToolButton>
              </Popover.Trigger>
              <Popover.Content size="1" align="end" className="vtt-panel-add-pop">
                <NewHandout
                  onDone={() => {
                    reload();
                    setAdding(false);
                  }}
                  onError={setActionError}
                />
              </Popover.Content>
            </Popover.Root>
          )}
        </HeaderActions>
      </div>
      {problem && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {problem}
        </div>
      )}
      {(data?.handouts.length ?? 0) > 0 && (
        <div className="vtt-form-row">
          <Search size={14} aria-hidden />
          <TextField.Root
            size="1"
            style={{ flex: 1 }}
            aria-label="Search handouts"
            placeholder="Search handouts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      {(data?.handouts.length ?? 0) > 0 && (
        <div className="vtt-filters">
          {filtersFor(dm).map((f) => (
            <button
              key={f}
              type="button"
              data-filter={f}
              className="vtt-chip"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : f[0]!.toUpperCase() + f.slice(1)}
            </button>
          ))}
          {tags.map((t) => (
            <button
              key={t}
              type="button"
              data-tag={t}
              className="vtt-chip"
              aria-pressed={tag === t}
              onClick={() => setTag(tag === t ? null : t)}
            >
              #{t}
            </button>
          ))}
        </div>
      )}
      {data &&
        nothingShown &&
        (data.handouts.length === 0 ? (
          <EmptyState>Nothing has been shared yet.</EmptyState>
        ) : (
          <span className="vtt-muted">No handout matches.</span>
        ))}
      {[...groups.pinned, ...groups.rest].map((h) => (
        <Item
          key={h.id}
          h={h}
          dm={dm}
          players={players}
          remove={(x) => void remove(x)}
          save={save}
          mark={(x, c) => void mark(x, c)}
          setRead={(x, r) => void setRead(x, r)}
          changed={reload}
          onError={setActionError}
        />
      ))}
      {groups.archived.length > 0 && (
        <>
          <button
            type="button"
            className="vtt-char-head"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((v) => !v)}
          >
            <span className="vtt-char-text">
              <b>Archived ({groups.archived.length})</b>
            </span>
            {showArchived ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
          {(showArchived || query.trim() !== '') &&
            groups.archived.map((h) => (
              <Item
                key={h.id}
                h={h}
                dm={dm}
                players={players}
                remove={(x) => void remove(x)}
                save={save}
                mark={(x, c) => void mark(x, c)}
                setRead={(x, r) => void setRead(x, r)}
                changed={reload}
                onError={setActionError}
              />
            ))}
        </>
      )}
    </div>
  );
}
