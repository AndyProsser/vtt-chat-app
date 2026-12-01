import { Select as RadixSelect } from '@radix-ui/themes';
import type { CSSProperties } from 'react';

import { fromKey, toKey } from '../lib/selectKey.js';
import type { SelectOption } from '../types/select.js';

/**
 * The one themed select for both apps (desktop panels and phone page). It is always the styled list, never
 * the operating system's native select popup, which looks out of place and stretches to the full height of a
 * small window. The list opens directly under the control and is capped to the room the window has left.
 * Colours come from the app's own theme tokens (`ui-select*` in `tokens.css`).
 */
export function Select({
  value,
  options,
  onChange,
  label,
  size = '1',
  variant,
  width,
  fullWidth,
  disabled,
  placeholder,
  id,
  style,
  className,
  itemClassName,
}: {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  /** The accessible name (there is usually a visible label elsewhere; this is what a screen reader says). */
  label: string;
  size?: '1' | '2' | '3';
  variant?: 'surface' | 'classic' | 'soft' | 'ghost';
  /** Minimum width of the control in px; it grows to fit its longest choice. */
  width?: number;
  /** Fill the width of the container (the phone page's forms). */
  fullWidth?: boolean;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  /** Extra style for the closed control (a flex share, say); merged after the width settings. */
  style?: CSSProperties;
  /** Extra class for the closed control. */
  className?: string;
  /** Extra class for each choice in the open list. */
  itemClassName?: string;
}) {
  return (
    <RadixSelect.Root
      size={size}
      value={toKey(value)}
      disabled={disabled}
      onValueChange={(v) => onChange(fromKey(v))}
    >
      <RadixSelect.Trigger
        id={id}
        aria-label={label}
        className={className ? `ui-select-trigger ${className}` : 'ui-select-trigger'}
        {...(variant ? { variant } : {})}
        {...(placeholder ? { placeholder } : {})}
        style={{ minWidth: width ?? 90, ...(fullWidth ? { width: '100%' } : {}), ...style }}
      />
      <RadixSelect.Content position="popper" sideOffset={4} className="ui-select-content">
        {options.map((o) => (
          <RadixSelect.Item
            key={toKey(o.value)}
            value={toKey(o.value)}
            disabled={o.disabled ?? false}
            className={itemClassName ? `ui-select-item ${itemClassName}` : 'ui-select-item'}
          >
            <span className="ui-select-row">
              {o.icon ? <span className="ui-select-icon">{o.icon}</span> : null}
              <span className="ui-select-name">{o.label}</span>
              {o.description ? <small className="ui-select-desc">{o.description}</small> : null}
            </span>
          </RadixSelect.Item>
        ))}
      </RadixSelect.Content>
    </RadixSelect.Root>
  );
}
