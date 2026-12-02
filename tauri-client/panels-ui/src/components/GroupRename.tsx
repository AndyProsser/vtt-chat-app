import { Popover, TextField, Tooltip } from '@radix-ui/themes';
import { Check, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  GROUP_NAME_MAX,
  GROUP_PILL_WORD,
  groupPillColor,
  nextGroupName,
} from '../lib/groupRename.js';
import { ToolButton } from './ToolButton.js';

/**
 * The DM's handle on one voice group in the left panel: a SPLIT pill (its own colour, the group's name on hover) that
 * opens the group's name (change it, Enter or the tick saves) beside a button to remove the group, whose players go
 * back to the Main Party. It replaces the old Voice Groups window, which held the same two controls and a copy of
 * the rail's drag lanes.
 */
export function GroupRename({
  name,
  colour,
  onRename,
  onRemove,
}: {
  name: string;
  /** The colour slot the server gave the group when it was made. */
  colour: number;
  onRename: (name: string) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const save = () => {
    const next = nextGroupName(name, text);
    if (next) onRename(next);
    setOpen(false);
  };
  const canSave = nextGroupName(name, text) !== undefined;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip content={name}>
        <Popover.Trigger>
          <button
            type="button"
            className="vtt-pill-status vtt-pill-group"
            style={{ color: groupPillColor(colour) }}
            aria-label={`${name}. Rename or remove it`}
            aria-expanded={open}
          >
            {GROUP_PILL_WORD}
          </button>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Content size="1" width="260px" side="right" align="center">
        <form
          className="vtt-form-row"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <TextField.Root
            size="1"
            style={{ flex: 1 }}
            aria-label="Group name"
            autoFocus
            maxLength={GROUP_NAME_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <ToolButton label="Save the name" submit disabled={!canSave}>
            <Check size={14} />
          </ToolButton>
          <ToolButton
            label={`Remove ${name} (its players go back to the Main Party)`}
            danger
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
          >
            <Trash2 size={13} />
          </ToolButton>
        </form>
      </Popover.Content>
    </Popover.Root>
  );
}
