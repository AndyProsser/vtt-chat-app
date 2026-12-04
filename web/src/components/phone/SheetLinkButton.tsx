import { sheetLink } from '@vtt-chat-app/shared';
import { Icon } from '@vtt-chat-app/ui-kit';

/**
 * An icon that opens a character's D&D Beyond sheet in the browser (a new tab, never inside the page). Nothing when the
 * character has no linked sheet, or the address is not a D&D Beyond character page. Anyone at the table may open anyone's
 * linked sheet: it is public on D&D Beyond already.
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
    <a
      className={`phone-sheet-link${className ? ` ${className}` : ''}`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      // Inside a card that opens the details when tapped: this is its own action.
      onClick={(event) => event.stopPropagation()}
    >
      <Icon name="externalLink" size={16} />
    </a>
  );
}
