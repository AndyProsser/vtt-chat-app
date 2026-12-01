import { Callout, Flex, Text } from '@radix-ui/themes';
import { sizeLabel } from '@vtt-chat-app/shared';
import { useCallback, useRef, useState } from 'react';

import { useConfirmClick } from '../../hooks/useConfirmClick.js';
import { noteHeadings } from '../../lib/phone/gmNotes.js';
import type { GmNoteFileItem, GmNotesData } from '../../types/phone.js';
import { BottomSheet } from './BottomSheet.js';
import { IconTool } from './IconTool.js';
import { LazyMarkdown } from './LazyMarkdown.js';

function FileRow({
  file,
  busy,
  onOpen,
  onDelete,
}: {
  file: GmNoteFileItem;
  busy: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const remove = useConfirmClick(onDelete);
  return (
    <li className="phone-note-file">
      <button type="button" className="phone-note-file-open" onClick={onOpen}>
        <Text weight="medium">{file.name}</Text>
        <Text size="1" color="gray">
          {file.kind === 'pdf' ? 'PDF' : 'Picture'} · {sizeLabel(file.bytes)}
        </Text>
      </button>
      <IconTool
        small
        danger
        disabled={busy}
        label={remove.armed ? 'Press again to delete it for good' : 'Delete this attachment'}
        icon="trash"
        pressed={remove.armed}
        onClick={remove.press}
      />
    </li>
  );
}

/**
 * The Game Master's notes page as it is read: the page, a list to jump to its headings, and the attachments below.
 * Presentation only; `GmNotesScreen` loads the page and does the saving, opening and uploading.
 */
export function GmNotesView({
  data,
  busy,
  error,
  onEdit,
  onOpenFile,
  onDeleteFile,
  onAttach,
  initialSheet,
}: {
  data: GmNotesData;
  busy: boolean;
  error?: string | undefined;
  onEdit: () => void;
  onOpenFile: (file: GmNoteFileItem) => void;
  onDeleteFile: (file: GmNoteFileItem) => void;
  onAttach: (file: File) => void;
  /** Which sheet starts open (for the tests; the page opens with none). */
  initialSheet?: 'contents' | 'files';
}) {
  const page = useRef<HTMLDivElement>(null);
  const headings = noteHeadings(data.body);
  const empty = data.body.trim() === '';
  const [sheet, setSheet] = useState<'contents' | 'files' | undefined>(initialSheet);
  const close = useCallback(() => setSheet(undefined), []);
  // The n-th heading in the list is the n-th heading drawn. The sheet closes first, then the page scrolls, so the
  // sheet cannot hold the scroll back.
  const jump = (index: number) => {
    setSheet(undefined);
    requestAnimationFrame(() =>
      page.current
        ?.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')
        [index]?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };
  return (
    <Flex direction="column" gap="3">
      {error && (
        <Callout.Root color="red" role="alert">
          <Callout.Text>{error}</Callout.Text>
        </Callout.Root>
      )}
      <div className="phone-notes-bar" role="toolbar" aria-label="Notes tools">
        {headings.length > 0 && (
          <IconTool
            label="Contents"
            icon="contents"
            text="Contents"
            onClick={() => setSheet('contents')}
          />
        )}
        <IconTool
          label={`Attachments (${data.files.length})`}
          icon="paperclip"
          text={String(data.files.length)}
          onClick={() => setSheet('files')}
        />
        <span className="phone-notes-bar-gap" />
        <IconTool label="Edit the notes" icon="pencil" onClick={onEdit} />
      </div>
      <section className="phone-info-card" aria-label="Notes">
        <Text size="1" weight="bold" color="gray" className="phone-info-label">
          Only you can read these
        </Text>
        {empty ? (
          <Text color="gray" size="2">
            Nothing here yet. Tap the pencil above to start: a few headings are ready for you.
          </Text>
        ) : (
          <div ref={page}>
            <LazyMarkdown text={data.body} rich />
          </div>
        )}
      </section>

      <BottomSheet open={sheet === 'contents'} title="Contents" onClose={close}>
        <ul className="phone-note-jump">
          {headings.map((h, i) => (
            <li key={`${i}:${h.text}`} style={{ paddingInlineStart: `${(h.level - 1) * 14}px` }}>
              <button type="button" onClick={() => jump(i)}>
                {h.text}
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>

      <BottomSheet open={sheet === 'files'} title="Attachments" onClose={close}>
        {error && (
          <Callout.Root color="red" role="alert">
            <Callout.Text>{error}</Callout.Text>
          </Callout.Root>
        )}
        {data.files.length === 0 ? (
          <Text color="gray" size="2">
            No attachments yet.
          </Text>
        ) : (
          <ul className="phone-note-files">
            {data.files.map((f) => (
              <FileRow
                key={f.id}
                file={f}
                busy={busy}
                onOpen={() => {
                  setSheet(undefined);
                  onOpenFile(f);
                }}
                onDelete={() => onDeleteFile(f)}
              />
            ))}
          </ul>
        )}
        <label className="phone-attach">
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,application/pdf"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onAttach(file);
            }}
          />
          <span>Attach a picture or PDF</span>
        </label>
      </BottomSheet>
    </Flex>
  );
}
