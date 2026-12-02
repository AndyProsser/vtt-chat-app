import { Tooltip } from '@radix-ui/themes';
import { type ButtonHTMLAttributes, forwardRef, useState } from 'react';

import { Icon, type IconName } from '@vtt-chat-app/ui-kit';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'type'> {
  /** What it does: the tooltip and the accessible name. */
  label: string;
  icon: IconName;
  /** Shown beside the icon (for the actions on a card, where a bare icon would be a guess). */
  text?: string;
  danger?: boolean;
  submit?: boolean;
  /** A toggle: shown filled while on. */
  pressed?: boolean;
  /** A compact button (loot cards and filters), sized to sit beside the item's heading. */
  small?: boolean;
}

/** True only while a sheet is handing focus back to the button that opened it. */
let restoringFocus = false;

/** Focuses `el` without popping its tooltip (the tip is for hover and for the person's own keyboard focus). */
export function focusQuietly(el: HTMLElement | null | undefined): void {
  restoringFocus = true;
  try {
    el?.focus?.();
  } finally {
    restoringFocus = false;
  }
}

/** An icon button with a tip: the same gold-outline control the desktop app uses (its ToolButton). */
export const IconTool = forwardRef<HTMLButtonElement, Props>(function IconTool(
  { label, icon, text, danger, submit, pressed, small, className, ...rest },
  ref,
) {
  const [tip, setTip] = useState(false);
  return (
    <Tooltip
      content={label}
      open={tip}
      // Focus handed back by a closing sheet (BottomSheet) is not a request for the tip.
      onOpenChange={(next) => {
        if (next && restoringFocus) return;
        setTip(next);
      }}
    >
      <button
        {...rest}
        ref={ref}
        type={submit ? 'submit' : 'button'}
        aria-label={label}
        aria-pressed={pressed}
        className={[
          'phone-tool',
          danger ? 'phone-tool-danger' : '',
          pressed ? 'phone-tool-on' : '',
          small ? 'phone-tool-sm' : '',
          className ?? '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <Icon name={icon} size={small ? 14 : 18} />
        {text !== undefined && <span className="phone-tool-text">{text}</span>}
      </button>
    </Tooltip>
  );
});
