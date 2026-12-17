import { Button, HoverCard } from '@radix-ui/themes';
import { GM_NOTES_BODY_MAX } from '@vtt-chat-app/shared';
import { BookOpen, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { editorStart } from '../../lib/gmNotes.js';
import { findHeading, takeNotesHeading, watchNotesRequests } from '../../lib/notesRequest.js';
import { takeView, watchView } from '../../lib/viewRequest.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import type { GmNoteFile, GmNotesData } from '../../types/index.js';
import { MarkdownEditor } from '../MarkdownEditor.js';
import { ToolButton } from '../ToolButton.js';
import { FilePreview } from './FilePreview.js';
import { NoteFiles } from './NoteFiles.js';
import { NotesMarkdown } from './NotesMarkdown.js';

interface Heading {
  level: number;
  text: string;
  el: HTMLElement;
}

/**
 * The DM's one page of notes. **View** mode reads it, with a book button that lists every heading on hover
 * (click to jump) and a paperclip for the attachments (add or remove any time); **edit** mode is the Markdown editor, with the starter headings on a
 * page that has never had text. Only the DM ever sees this.
 */
export function NotesPage({ data, reload }: { data: GmNotesData; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [discarding, setDiscarding] = useState(false);
  const [preview, setPreview] = useState<GmNoteFile | null>(null);
  const [headings, setHeadings] = useState<Heading[]>([]);
  const content = useRef<HTMLDivElement>(null);
  const seeded = useRef(false);
  // The notes as they were when editing began. They can change underneath (an accepted Lore Import suggestion, another
  // window): an untouched editor takes the new text, a touched one asks before its Save replaces it.
  const [base, setBase] = useState<{ body: string; updatedAt: number | null }>(data);
  const [clash, setClash] = useState(false);
  const dirty = editing && draft !== base.body && draft !== editorStart(base.body);
  const changedUnderneath = editing && data.updatedAt !== base.updatedAt;
  if (changedUnderneath && !dirty) {
    setBase(data);
    setDraft(editorStart(data.body));
  }

  // The headings are read from what was drawn, so the sidebar always matches the page, whatever the Markdown.
  useEffect(() => {
    if (editing || !content.current) return setHeadings([]);
    const found = [...content.current.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')];
    setHeadings(
      found.map((el) => ({
        level: Number(el.tagName.slice(1)),
        text: el.textContent ?? '',
        el,
      })),
    );
  }, [editing, data.body]);

  // Recall opens the notes at a heading: scroll to it once the page is drawn (and again for a later request).
  const [nudge, setNudge] = useState(0);
  useEffect(() => watchNotesRequests(() => setNudge((n) => n + 1)), []);
  useEffect(() => {
    if (editing || headings.length === 0) return;
    const wanted = takeNotesHeading();
    if (wanted === undefined) return;
    findHeading(headings, wanted)?.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [headings, nudge, editing]);

  // Recall opens an attachment (a PDF at a page: its preview reads the page itself).
  const [filePing, setFilePing] = useState(0);
  useEffect(() => watchView('notes-file', '', () => setFilePing((n) => n + 1)), []);
  useEffect(() => {
    const mediaId = takeView('notes-file', '');
    const file = mediaId === undefined ? undefined : data.files.find((f) => f.mediaId === mediaId);
    if (file) setPreview(file);
  }, [data.files, filePing]);

  // A page that has never had text starts with the starter headings, saved straight away so there is always an outline.
  useEffect(() => {
    if (seeded.current || data.body.trim() !== '') return;
    seeded.current = true;
    void campaignApi('PUT', 'gm/notes', { body: editorStart('') }).then(reload, () => undefined);
  }, [data.body, reload]);

  function startEditing() {
    takeCurrent();
    setError(undefined);
    setDiscarding(false);
    setEditing(true);
  }

  function takeCurrent() {
    setBase(data);
    setDraft(editorStart(data.body));
    setClash(false);
  }

  async function save(anyway = false) {
    if (changedUnderneath && !anyway) return setClash(true);
    setClash(false);
    setSaving(true);
    setError(undefined);
    try {
      if (!anyway) await saveChecked();
      else await campaignApi('PUT', 'gm/notes', { body: draft });
      reload();
      setEditing(false);
    } catch (e) {
      // Changed on another device (a suggestion accepted on the phone, say): fetch it, and ask.
      if ((e as { code?: unknown }).code === 'conflict') {
        reload();
        return setClash(true);
      }
      setError(accountErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function saveChecked() {
    try {
      await campaignApi('POST', 'gm/notes/save', { body: draft, base: base.updatedAt });
    } catch (e) {
      // A server from before 0.9.1 has no such route.
      if ((e as { code?: unknown }).code !== 'not_found') throw e;
      await campaignApi('PUT', 'gm/notes', { body: draft });
    }
  }

  function cancel() {
    if (dirty && !discarding) return setDiscarding(true);
    setEditing(false);
    setDiscarding(false);
  }

  const shown = data.body.trim() === '';
  return (
    <div className="vtt-notes">
      <div className="vtt-notes-main">
        <div className="vtt-form-row">
          {!editing && headings.length > 0 && (
            <HoverCard.Root openDelay={80} closeDelay={150}>
              <HoverCard.Trigger>
                <button type="button" className="vtt-tool" aria-label="Contents of the notes">
                  <BookOpen size={14} />
                </button>
              </HoverCard.Trigger>
              <HoverCard.Content size="1" side="bottom" align="start">
                <nav aria-label="Headings" className="vtt-notes-toc">
                  {headings.map((h, i) => (
                    <button
                      key={i}
                      type="button"
                      className="vtt-notes-heading"
                      style={{ paddingLeft: 4 + (h.level - 1) * 10 }}
                      onClick={() => h.el.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    >
                      {h.text}
                    </button>
                  ))}
                </nav>
              </HoverCard.Content>
            </HoverCard.Root>
          )}
          <b className="vtt-head">{editing ? 'Editing your notes' : 'Your notes'}</b>
          <span className="vtt-spacer" />
          <NoteFiles
            files={data.files}
            maxFileBytes={data.maxFileBytes}
            editing
            onOpen={setPreview}
            onChanged={reload}
          />
          {!editing && (
            <ToolButton label="Edit the notes" onClick={startEditing}>
              <Pencil size={14} />
            </ToolButton>
          )}
        </div>
        <span className="vtt-muted">Only you can see these notes.</span>
        {editing ? (
          <form
            className="vtt-session"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <MarkdownEditor
              value={draft}
              onChange={setDraft}
              maxLength={GM_NOTES_BODY_MAX}
              label="DM notes"
              placeholder="Anything you want to remember, in Markdown…"
              previewLabel="Preview the notes"
              renderPreview={(text) => <NotesMarkdown text={text} />}
            />
            {error && (
              <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
                {error}
              </div>
            )}
            {clash && (
              <div className="vtt-form-row" role="alert">
                <span>These notes changed while you were editing.</span>
                <Button size="1" type="button" variant="soft" onClick={() => void save(true)}>
                  Save mine anyway
                </Button>
                <Button size="1" type="button" variant="soft" color="gray" onClick={takeCurrent}>
                  Show the new notes
                </Button>
              </div>
            )}
            <div className="vtt-form-row">
              <Button size="1" type="submit" loading={saving}>
                Save
              </Button>
              <Button size="1" type="button" variant="soft" color="gray" onClick={cancel}>
                {discarding ? 'Discard changes?' : 'Cancel'}
              </Button>
            </div>
          </form>
        ) : shown ? (
          <span className="vtt-muted">
            Nothing here yet. Press the pencil to start; the page begins with a few headings to
            prompt you, and you can delete any of them.
          </span>
        ) : (
          <NotesMarkdown ref={content} text={data.body} />
        )}
      </div>
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
