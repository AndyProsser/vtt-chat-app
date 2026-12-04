import { IconButton, Popover } from '@radix-ui/themes';
import { TableOfContents } from 'lucide-react';
import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';

import { guideHeadings } from '../lib/guide.js';

/** How long the list stays open after the mouse leaves it, so moving from the icon to the list does not close it. */
const CLOSE_DELAY_MS = 250;

/**
 * The guide's contents, as an icon at the start of its sticky header: it lists the guide's sections and sub-sections, and
 * choosing one jumps to it (`onJump` gets the heading's id) and closes the list. With a mouse, hovering the icon opens the
 * list (and leaving both closes it); a click or a tap toggles it, so a phone or a keyboard gets it too. Nothing when the
 * guide has no sections.
 */
export function GuideContents({ text, onJump }: { text: string; onJump: (id: string) => void }) {
  const headings = useMemo(() => guideHeadings(text), [text]);
  const [open, setOpen] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Opened by a hovering mouse: focus stays where it is (a click, a tap or the keyboard moves it into the list).
  const byHover = useRef(false);
  const cancelClose = () => clearTimeout(closing.current);
  const hoverIn = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    cancelClose();
    if (!open) byHover.current = true;
    setOpen(true);
  };
  const hoverOut = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    cancelClose();
    closing.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };
  useEffect(() => cancelClose, []);
  if (headings.length === 0) return null;
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) byHover.current = false;
        setOpen(next);
      }}
    >
      <Popover.Trigger>
        <IconButton
          variant="soft"
          size="2"
          aria-label="Contents of this guide"
          onPointerEnter={hoverIn}
          onPointerLeave={hoverOut}
          onClick={(e) => {
            // A hovering mouse has already opened it: its click keeps the list open instead of closing it again.
            if (open && byHover.current) {
              e.preventDefault();
              byHover.current = false;
            }
          }}
        >
          <TableOfContents size={16} aria-hidden />
        </IconButton>
      </Popover.Trigger>
      <Popover.Content
        size="1"
        align="start"
        className="ui-guide-toc"
        onPointerEnter={hoverIn}
        onPointerLeave={hoverOut}
        onOpenAutoFocus={(e) => {
          if (byHover.current) e.preventDefault();
        }}
      >
        <nav aria-label="Sections">
          {headings.map((h) => (
            <button
              key={`${h.id}-${h.text}`}
              type="button"
              className="ui-guide-toc-item"
              data-level={h.level}
              onClick={() => {
                cancelClose();
                setOpen(false);
                onJump(h.id);
              }}
            >
              {h.text}
            </button>
          ))}
        </nav>
      </Popover.Content>
    </Popover.Root>
  );
}
