import { ChevronDown, ChevronRight, Copy, Pencil, Play, Plus, Square, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { copyBody, layerLine } from '../../lib/sceneDraft.js';
import { sceneIcon } from '../../lib/sceneIcons.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import type { SoundScene } from '../../types/index.js';
import { SceneEditor } from '../deck/SceneEditor.js';
import { ToolButton } from '../ToolButton.js';

/**
 * Your scenes and the included ones. Open a scene to see its layers; start or stop it; **duplicate** one to make a
 * custom version you can change (the included ones cannot be edited); edit or delete your own.
 */
export function ScenesManager({
  allSounds,
  scenes,
  activeScene,
  onStart,
  onStop,
  onChanged,
}: {
  allSounds: { id: string; name: string }[];
  scenes: SoundScene[];
  activeScene: string | undefined;
  onStart: (sceneId: string) => void;
  onStop: () => void;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<SoundScene | 'new'>();
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState<string>();
  const soundName = (id: string) => allSounds.find((s) => s.id === id)?.name ?? 'Unknown sound';

  async function remove(scene: SoundScene) {
    try {
      setError(undefined);
      await campaignApi('DELETE', `soundboard/scenes/${scene.id}`);
      onChanged();
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }
  async function duplicate(scene: SoundScene) {
    try {
      setError(undefined);
      const r = await campaignApi<{ scene: SoundScene }>(
        'POST',
        'soundboard/scenes',
        copyBody(scene),
      );
      onChanged();
      setEditing(r.scene);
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
      {scenes.map((sc) => {
        const Icon = sceneIcon(sc.name);
        const on = activeScene === sc.id;
        const expanded = open === sc.id;
        return (
          <div key={sc.id} className="vtt-scene-card">
            <div className="vtt-set-item">
              <ToolButton
                label={expanded ? `Hide the layers of ${sc.name}` : `Show the layers of ${sc.name}`}
                onClick={() => setOpen(expanded ? undefined : sc.id)}
              >
                {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </ToolButton>
              <span className="vtt-set-ic">
                <Icon size={15} aria-hidden />
              </span>
              <span className="vtt-set-label">
                <span>{sc.name}</span>
                <small>
                  {sc.layers.length} {sc.layers.length === 1 ? 'layer' : 'layers'}
                  {sc.shared ? ', included' : ''}
                </small>
              </span>
              <ToolButton
                label={on ? `Stop ${sc.name}` : `Start ${sc.name}`}
                pressed={on}
                onClick={() => (on ? onStop() : onStart(sc.id))}
              >
                {on ? <Square size={13} /> : <Play size={13} />}
              </ToolButton>
              <ToolButton
                label={`Duplicate ${sc.name} to make your own version`}
                onClick={() => void duplicate(sc)}
              >
                <Copy size={14} />
              </ToolButton>
              {!sc.shared && (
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
            {expanded && (
              <ul className="vtt-scene-layers">
                {sc.layers.map((l) => (
                  <li key={l.id}>{layerLine(l, soundName)}</li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
