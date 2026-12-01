import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { sceneIcon } from '../../lib/sceneIcons.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import type { SoundScene } from '../../types/index.js';
import { SceneEditor } from '../deck/SceneEditor.js';
import { ToolButton } from '../ToolButton.js';

/** Your scenes: add, change and remove. (Starting one is the Scene picker's job.) */
export function ScenesManager({
  allSounds,
  scenes,
  onChanged,
}: {
  allSounds: { id: string; name: string }[];
  scenes: SoundScene[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<SoundScene | 'new'>();
  const [error, setError] = useState<string>();
  async function remove(scene: SoundScene) {
    try {
      setError(undefined);
      await campaignApi('DELETE', `soundboard/scenes/${scene.id}`);
      onChanged();
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }
  if (editing) {
    return (
      <SceneEditor
        sounds={allSounds}
        scene={editing === 'new' ? undefined : editing}
        onDone={(saved) => {
          setEditing(undefined);
          if (saved) onChanged();
        }}
      />
    );
  }
  return (
    <div className="vtt-set-pane">
      <div className="vtt-set-head">
        <span className="vtt-set-sub">Scenes</span>
        <ToolButton label="New scene" text="New" onClick={() => setEditing('new')}>
          <Plus size={14} />
        </ToolButton>
      </div>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {scenes.length === 0 && <span className="vtt-muted">No scenes yet.</span>}
      {scenes.map((sc) => (
        <div key={sc.id} className="vtt-set-item">
          <span className="vtt-set-ic">
            {(() => {
              const Icon = sceneIcon(sc.name);
              return <Icon size={15} aria-hidden />;
            })()}
          </span>
          <span className="vtt-set-label">
            <span>{sc.name}</span>
            <small>
              {sc.layers.length} {sc.layers.length === 1 ? 'layer' : 'layers'}
            </small>
          </span>
          {sc.shared ? (
            <small className="vtt-muted">Included</small>
          ) : (
            <>
              <ToolButton label={`Edit ${sc.name}`} onClick={() => setEditing(sc)}>
                <Pencil size={14} />
              </ToolButton>
              <ToolButton label={`Delete ${sc.name}`} danger onClick={() => void remove(sc)}>
                <Trash2 size={14} />
              </ToolButton>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
