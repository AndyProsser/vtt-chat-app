import { TextField } from '@radix-ui/themes';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import { usePortrait } from '../../hooks/usePortrait.js';
import {
  portraitLineAccept,
  portraitLineAdd,
  portraitLineEdit,
  portraitLineRemove,
} from '../../lib/tauriBridge.js';
import { ToolButton } from '../ToolButton.js';

const MAX_CHARS = 200;

/** The short portrait the bard draws on: a few lines the player or the DM can change, and the DM's hooks. */
export function PortraitSection({ characterId }: { characterId: string }) {
  const { available, view, error, change } = usePortrait(characterId);
  const [added, setAdded] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string }>();
  if (!available || (!view && !error)) return null;

  const add = async () => {
    const text = added.trim();
    if (text && (await change(() => portraitLineAdd(characterId, text)))) setAdded('');
  };
  const save = async () => {
    if (!editing?.text.trim()) return;
    const { id, text } = editing;
    if (await change(() => portraitLineEdit(characterId, id, text.trim()))) setEditing(undefined);
  };

  return (
    <section className="vtt-sessions" aria-label="Portrait">
      <b>Portrait</b>
      <span className="vtt-muted">
        The bard uses these lines. The player can read them. A line read from the sheet waits until
        the player or the DM accepts it.
      </span>
      {view && !view.hooks && (
        <span className="vtt-muted">
          The DM also sees plot hooks drawn from your sheet’s writing.
        </span>
      )}
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {view && (
        <>
          {view.lines.length === 0 && <span className="vtt-muted">Nothing yet.</span>}
          {view.lines.map((line) =>
            editing?.id === line.id ? (
              <div className="vtt-form-row" key={line.id}>
                <TextField.Root
                  size="1"
                  style={{ flex: 1 }}
                  aria-label="Edit the line"
                  maxLength={MAX_CHARS}
                  value={editing.text}
                  onChange={(e) => setEditing({ id: line.id, text: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && void save()}
                />
                <ToolButton label="Save the line" onClick={() => void save()}>
                  <Check size={14} />
                </ToolButton>
                <ToolButton label="Keep it as it was" onClick={() => setEditing(undefined)}>
                  <X size={14} />
                </ToolButton>
              </div>
            ) : (
              <div className="vtt-form-row" key={line.id}>
                <span style={{ flex: 1 }}>
                  {line.text}
                  {!line.approved && (
                    <span className="vtt-muted" style={{ display: 'block' }}>
                      Waiting to be accepted
                    </span>
                  )}
                </span>
                {!line.approved && (
                  <ToolButton
                    label="Let the bard use this line"
                    onClick={() => void change(() => portraitLineAccept(characterId, line.id))}
                  >
                    <Check size={14} />
                  </ToolButton>
                )}
                <ToolButton
                  label="Edit this line"
                  onClick={() => setEditing({ id: line.id, text: line.text })}
                >
                  <Pencil size={14} />
                </ToolButton>
                <ToolButton
                  label="Remove this line"
                  onClick={() => void change(() => portraitLineRemove(characterId, line.id))}
                >
                  <Trash2 size={14} />
                </ToolButton>
              </div>
            ),
          )}
          <div className="vtt-form-row">
            <TextField.Root
              size="1"
              style={{ flex: 1 }}
              aria-label="A new line"
              placeholder="How they behave or look"
              maxLength={MAX_CHARS}
              value={added}
              onChange={(e) => setAdded(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void add()}
            />
            <ToolButton label="Add the line" disabled={!added.trim()} onClick={() => void add()}>
              <Plus size={14} />
            </ToolButton>
          </div>
          {view.hooks && view.hooks.length > 0 && (
            <>
              <b>Hooks</b>
              <span className="vtt-muted">For the DM only.</span>
              <ul>
                {view.hooks.map((hook) => (
                  <li key={hook}>{hook}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
