import type { LoreSource } from '@vtt-chat-app/shared';
import { Check, ClipboardType, FileText, Mic, RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { SOURCE_STATUS_LABEL } from '../../lib/loreSources.js';
import { ToolButton } from '../ToolButton.js';
import { TranscriptEditor } from './TranscriptEditor.js';

export function SourceRow({
  source,
  onRemove,
  onReadAgain,
  onChanged,
}: {
  source: LoreSource;
  onRemove: () => void;
  onReadAgain: () => void;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const label =
    source.kind === 'image' && source.status === 'no-text'
      ? 'Picture'
      : SOURCE_STATUS_LABEL[source.status];
  return (
    <div className="vtt-lore-row">
      {source.kind === 'paste' ? (
        <ClipboardType size={14} />
      ) : source.kind === 'audio' ? (
        <Mic size={14} />
      ) : (
        <FileText size={14} />
      )}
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
      {source.status === 'failed' && (
        <ToolButton label={`Try ${source.title} again`} onClick={onReadAgain}>
          <RotateCw size={13} />
        </ToolButton>
      )}
      {source.kind === 'audio' && source.status === 'ready' && (
        <TranscriptEditor sourceId={source.id} title={source.title} onSaved={onChanged} />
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
