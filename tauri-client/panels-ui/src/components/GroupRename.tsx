import { Button, Popover, TextField } from '@radix-ui/themes';
import { Tag, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { GROUP_NAME_MAX, nextGroupName } from '../lib/groupRename.js';
import { ToolButton } from './ToolButton.js';

/**
 * The DM's handle on one voice group in the left panel: a small tag button that opens the group's name (change it,
 * Enter saves) and a button to remove the group, whose players go back to the Main Party. It replaces the old
 * Voice Groups window, which held the same two controls and a copy of the rail's drag lanes.
 */
export function GroupRename({
  name,
  onRename,
  onRemove,
}: {
  name: string;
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
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger>
        <ToolButton label={`Rename ${name}`} pressed={open}>
          <Tag size={12} />
        </ToolButton>
      </Popover.Trigger>
      <Popover.Content size="1" width="240px" side="right" align="start">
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
          <Button size="1" type="submit" disabled={nextGroupName(name, text) === undefined}>
            Save
          </Button>
        </form>
        <div className="vtt-form-row" style={{ marginTop: 8 }}>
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
          <span className="vtt-muted">Remove group</span>
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}
