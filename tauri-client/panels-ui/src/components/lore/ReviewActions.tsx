import { Button, IconButton } from '@radix-ui/themes';
import { Check, CheckCheck, X } from 'lucide-react';

/**
 * Accept and Decline as two small icons, for the top right of a card. They have no words on them, so each carries its
 * name as the accessible label and the hover text. `buildAgain` stands in for Accept when the section has changed since
 * the suggestion was made and it can no longer be taken as it is.
 */
export function ReviewActions({
  onAccept,
  onDecline,
  declineLabel = 'Decline',
  acceptDisabled = false,
  buildAgain,
}: {
  onAccept: () => void;
  onDecline: () => void;
  declineLabel?: string;
  acceptDisabled?: boolean;
  buildAgain?: () => void;
}) {
  return (
    <div className="vtt-lore-actions">
      {buildAgain ? (
        <Button size="1" onClick={buildAgain}>
          Transmute again
        </Button>
      ) : (
        <IconButton
          size="1"
          aria-label="Accept"
          title="Accept"
          disabled={acceptDisabled}
          onClick={onAccept}
        >
          <Check size={14} />
        </IconButton>
      )}
      <IconButton
        size="1"
        variant="soft"
        color="gray"
        aria-label={declineLabel}
        title={declineLabel}
        onClick={onDecline}
      >
        <X size={14} />
      </IconButton>
    </div>
  );
}

/** Takes every suggestion in the stage at once. */
export function AcceptAllButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
  return (
    <IconButton
      size="1"
      aria-label="Accept all"
      title="Accept all"
      loading={loading}
      onClick={onClick}
    >
      <CheckCheck size={14} />
    </IconButton>
  );
}
