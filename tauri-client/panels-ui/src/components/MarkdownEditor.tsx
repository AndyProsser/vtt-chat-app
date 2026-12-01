import { TextArea } from '@radix-ui/themes';
import { MAX_TEXT_HANDOUT_CHARS } from '@vtt-chat-app/shared';
import { Bold, Eye, Heading2, Italic, List, Minus, Pencil, Quote } from 'lucide-react';
import { useRef, useState } from 'react';

import { applyFormat, type FormatKind } from '../lib/markdownFormat.js';
import { MarkdownView } from './MarkdownView.js';
import { ToolButton } from './ToolButton.js';

const TOOLS: { kind: FormatKind; label: string; icon: typeof Bold }[] = [
  { kind: 'bold', label: 'Bold', icon: Bold },
  { kind: 'italic', label: 'Italic', icon: Italic },
  { kind: 'heading', label: 'Heading', icon: Heading2 },
  { kind: 'list', label: 'Bulleted list', icon: List },
  { kind: 'quote', label: 'Quote (read-aloud text)', icon: Quote },
  { kind: 'rule', label: 'Divider', icon: Minus },
];

/** A small Markdown editor: a toolbar over a textarea, and a preview of what the players will read. */
export function MarkdownEditor({
  value,
  onChange,
  maxLength = MAX_TEXT_HANDOUT_CHARS,
  label = 'Handout text',
  placeholder = 'Write the handout in Markdown…',
  previewLabel = 'Preview what players will read',
  rich = false,
  renderPreview = (text) => <MarkdownView text={text} rich={rich} />,
}: {
  value: string;
  onChange: (text: string) => void;
  maxLength?: number;
  /** The text box's accessible name. */
  label?: string;
  placeholder?: string;
  previewLabel?: string;
  /** The preview shows tables and checklists (handouts); descriptions and session notes stay simple. */
  rich?: boolean;
  /** How the preview draws the text (the GM notes draw links and headings their own way). */
  renderPreview?: (text: string) => React.ReactNode;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);

  function format(kind: FormatKind) {
    const el = area.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const edit = applyFormat(value, start, end, kind);
    onChange(edit.text);
    // Restore the selection once React has put the new text in.
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(edit.start, edit.end);
    });
  }

  return (
    <div className="vtt-editor">
      <div className="vtt-form-row">
        {TOOLS.map(({ kind, label, icon: Icon }) => (
          <ToolButton key={kind} label={label} disabled={preview} onClick={() => format(kind)}>
            <Icon size={14} />
          </ToolButton>
        ))}
        <span className="vtt-spacer" />
        <ToolButton
          label={preview ? 'Back to editing' : previewLabel}
          pressed={preview}
          onClick={() => setPreview((p) => !p)}
        >
          {preview ? <Pencil size={14} /> : <Eye size={14} />}
        </ToolButton>
      </div>
      {preview ? (
        <div className="vtt-editor-preview">
          {value.trim() ? (
            renderPreview(value)
          ) : (
            <span className="vtt-muted">Nothing to preview yet.</span>
          )}
        </div>
      ) : (
        <TextArea
          spellCheck
          size="1"
          ref={area}
          className="vtt-editor-area"
          aria-label={label}
          placeholder={placeholder}
          value={value}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
