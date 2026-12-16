import type { LoreSource } from '@vtt-chat-app/shared';
import { Check, ClipboardType, FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { SOURCE_STATUS_LABEL } from '../../lib/loreSources.js';
import { ToolButton } from '../ToolButton.js';

export function SourceRow({ source, onRemove }: { source: LoreSource; onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  const label =
    source.kind === 'image' && source.status === 'no-text'
      ? 'Picture'
      : SOURCE_STATUS_LABEL[source.status];
  return (
    <div className="vtt-lore-row">
      {source.kind === 'paste' ? <ClipboardType size={14} /> : <FileText size={14} />}
      <span className="vtt-lore-title" title={source.title}>
        {source.title}
      </span>
      {source.status === 'ready' ? (
        <span className="vtt-lore-ok" role="img" aria-label={label}>
          <Check size={13} />
        </span>
      ) : (
        <small className="vtt-muted">{label}</small>
      )}
      {asking ? (
        <button type="button" className="vtt-notes-sure" onClick={onRemove}>
          Remove?
        </button>
      ) : (
        <ToolButton label={`Remove ${source.title}`} danger onClick={() => setAsking(true)}>
          <Trash2 size={13} />
        </ToolButton>
      )}
    </div>
  );
}
