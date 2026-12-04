import { sheetLink } from '@vtt-chat-app/shared';
import { ExternalLink } from 'lucide-react';

import { openExternalLink } from '../lib/tauriBridge.js';

/**
 * An icon that opens a character's D&D Beyond sheet in the person's own browser (never inside the app). Nothing when the
 * character has no linked sheet, or the address is not a D&D Beyond character page. Anyone at the table may open anyone's
 * linked sheet: it is public on D&D Beyond already (Andy, 2026-12-02).
 */
export function SheetLinkButton({
  url,
  name,
  className,
}: {
  url: string | null | undefined;
  name: string;
  className?: string;
}) {
  const href = sheetLink(url);
  if (!href) return null;
  const label = `Open ${name}'s sheet on D&D Beyond`;
  return (
    <button
      type="button"
      className={`vtt-sheet-link${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={label}
      onClick={(event) => {
        // Inside a card that opens the details when pressed: this is its own action.
        event.stopPropagation();
        void openExternalLink(href).catch(console.error);
      }}
    >
      <ExternalLink size={14} aria-hidden />
    </button>
  );
}
