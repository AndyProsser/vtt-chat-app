import { HoverCard } from '@radix-ui/themes';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface PickerChoice {
  id: string;
  name: string;
  note?: string;
  icon: LucideIcon;
}

/**
 * A button showing the current choice (icon and name) whose other choices open on hover. A click on the
 * button while something is chosen stops it (`onStop`); a click on a choice switches to it. With nothing
 * chosen the button says `idle`, and a click opens the list too, so it works without a mouse hover.
 */
export function HoverPicker({
  title,
  idle,
  idleIcon,
  choices,
  activeId,
  onChoose,
  onStop,
  side = 'right',
  compact = false,
  disabled = false,
}: {
  title: string;
  idle: string;
  idleIcon: LucideIcon;
  choices: PickerChoice[];
  activeId: string | undefined;
  onChoose: (id: string) => void;
  onStop: () => void;
  side?: 'right' | 'bottom';
  /** One line, for the drawer. */
  compact?: boolean;
  /** Not usable now (effects are off): dimmed, and the list does not open. */
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // No list while effects are off (voice not connected): nothing in it would work, so hovering shows nothing.
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  const active = choices.find((c) => c.id === activeId);
  const Icon = active?.icon ?? idleIcon;
  return (
    <HoverCard.Root
      open={open && !disabled}
      onOpenChange={(next) => setOpen(next && !disabled)}
      openDelay={80}
      closeDelay={150}
    >
      <HoverCard.Trigger>
        <button
          type="button"
          className={`vtt-hpick${active ? ' vtt-hpick-on' : ''}${compact ? ' vtt-hpick-compact' : ''}${disabled ? ' vtt-tool-dim' : ''}`}
          aria-disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open && !disabled}
          aria-label={active ? `${title}: ${active.name}. Click to stop` : `${title}: ${idle}`}
          onClick={() => (active ? onStop() : disabled ? undefined : setOpen((o) => !o))}
        >
          <span className="vtt-hpick-ic">
            <Icon size={16} aria-hidden />
          </span>
          <span className="vtt-hpick-text">
            <small>{title}</small>
            <span title={active ? active.name : idle}>{active ? active.name : idle}</span>
          </span>
        </button>
      </HoverCard.Trigger>
      <HoverCard.Content size="1" side={side} align="start" className="vtt-hpick-list">
        <div role="listbox" aria-label={title}>
          {choices.length === 0 && <span className="vtt-muted">Nothing here yet.</span>}
          {choices.map((c) => {
            const ChoiceIcon = c.icon;
            return (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={c.id === activeId}
                title={c.note}
                className={`vtt-hpick-item${c.id === activeId ? ' vtt-hpick-on' : ''}`}
                disabled={disabled}
                onClick={() => {
                  onChoose(c.id);
                  setOpen(false);
                }}
              >
                <ChoiceIcon size={15} aria-hidden />
                <span>{c.name}</span>
              </button>
            );
          })}
        </div>
      </HoverCard.Content>
    </HoverCard.Root>
  );
}
