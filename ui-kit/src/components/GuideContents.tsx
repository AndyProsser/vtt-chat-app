import { Button, Popover } from '@radix-ui/themes';
import { BookOpen } from 'lucide-react';
import { useMemo, useState } from 'react';

import { guideHeadings } from '../lib/guide.js';

/**
 * A **Contents** button for a guide's sticky header: it lists the guide's sections and sub-sections, and choosing one jumps
 * to it (`onJump` gets the heading's id) and closes the list. Nothing when the guide has no sections.
 */
export function GuideContents({ text, onJump }: { text: string; onJump: (id: string) => void }) {
  const headings = useMemo(() => guideHeadings(text), [text]);
  const [open, setOpen] = useState(false);
  if (headings.length === 0) return null;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger>
        <Button variant="soft" size="1" aria-label="Contents of this guide">
          <BookOpen size={14} aria-hidden /> Contents
        </Button>
      </Popover.Trigger>
      <Popover.Content size="1" align="end" className="ui-guide-toc">
        <nav aria-label="Sections">
          {headings.map((h) => (
            <button
              key={`${h.id}-${h.text}`}
              type="button"
              className="ui-guide-toc-item"
              data-level={h.level}
              onClick={() => {
                setOpen(false);
                onJump(h.id);
              }}
            >
              {h.text}
            </button>
          ))}
        </nav>
      </Popover.Content>
    </Popover.Root>
  );
}
