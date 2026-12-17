import { IconButton } from '@radix-ui/themes';
import { Icon } from '@vtt-chat-app/ui-kit';

/** The one Back button, so every screen that goes back looks the same: an arrow, as phone apps have it. */
export function BackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <IconButton
      type="button"
      size="3"
      variant="soft"
      aria-label="Back"
      title="Back"
      onClick={onClick}
      {...(disabled ? { disabled } : {})}
    >
      <Icon name="arrowLeft" size={22} />
    </IconButton>
  );
}
