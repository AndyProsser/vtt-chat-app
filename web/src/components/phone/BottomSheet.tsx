import { Heading } from '@radix-ui/themes';
import { type ReactNode, useEffect, useId, useRef } from 'react';

import { focusQuietly, IconTool } from './IconTool.js';

/**
 * A panel that rises from the bottom of the screen over the page: a title, a close button and the content. Tapping
 * the dim area, the close button or Escape closes it; focus moves in when it opens and back to what opened it.
 * Rendered in place (no portal) and only while `open`, so a closed sheet costs nothing.
 */
export function BottomSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const heading = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      // It is modal: Tab goes round inside the sheet instead of out to the page behind it.
      if (e.key !== 'Tab' || !panel.current) return;
      const stops = [
        ...panel.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => !(el as HTMLInputElement).disabled);
      const first = stops[0];
      const last = stops.at(-1);
      if (!first || !last) return;
      const from = document.activeElement;
      if (e.shiftKey && (from === first || from === panel.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && from === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      focusQuietly(opener);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="phone-bsheet-scrim" onClick={onClose}>
      <div
        ref={panel}
        className="phone-bsheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="phone-bsheet-head">
          <Heading size="4" as="h2" id={heading}>
            {title}
          </Heading>
          <IconTool small label="Close" icon="x" onClick={onClose} />
        </header>
        <div className="phone-bsheet-body">{children}</div>
      </div>
    </div>
  );
}
