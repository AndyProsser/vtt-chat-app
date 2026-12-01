import {
  Copy,
  Eye,
  EyeOff,
  Pencil,
  Play,
  Plus,
  Repeat,
  Shuffle,
  Square,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';

import { copyBody } from '../../lib/sceneDraft.js';
import { sceneIcon } from '../../lib/sceneIcons.js';
import { accountErrorMessage, campaignApi } from '../../lib/tauriBridge.js';
import type { SoundScene } from '../../types/index.js';
import { SceneEditor } from '../deck/SceneEditor.js';
import { ToolButton } from '../ToolButton.js';

/**
 * Your scenes and the included ones, as a list of cards. The eye opens a card to show its layers (for your own
 * scenes the pencil edits them instead); **duplicate** at the bottom right of an open card makes a copy you can
 * change, since the included scenes cannot be edited. **New** opens a card of its own at the top.
 */
export function ScenesManager({
  allSounds,
  scenes,
  activeScene,
  canPlay,
  onStart,
  onStop,
  onChanged,
}: {
  allSounds: { id: string; name: string; takes?: { id: string }[] }[];
  scenes: SoundScene[];
  activeScene: string | undefined;
  /** In the voice channel: a scene can be started (stopping one always works). */
  canPlay: boolean;
  onStart: (sceneId: string) => void;
  onStop: () => void;
  onChanged: () => void;
}) {
  /** The scene being edited, or `'new'`. */
  const [editing, setEditing] = useState<string>();
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState<string>();
  const soundName = (id: string) => allSounds.find((s) => s.id === id)?.name ?? 'Unknown sound';

  async function remove(scene: SoundScene) {
    try {
      setError(undefined);
      await campaignApi('DELETE', `soundboard/scenes/${scene.id}`);
      setOpen(undefined);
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
      setOpen(undefined);
      setEditing(r.scene.id);
    } catch (e) {
      setError(accountErrorMessage(e));
    }
  }
  const done = (saved: boolean) => {
    setEditing(undefined);
    if (saved) onChanged();
  };
  return (
    <div className="vtt-set-pane">
      <div className="vtt-set-head">
        <span className="vtt-set-sub">Scenes</span>
        <ToolButton
          label="New scene"
          text="New"
          disabled={editing === 'new'}
          onClick={() => setEditing('new')}
        >
          <Plus size={14} />
        </ToolButton>
      </div>
      {error && (
        <div className="vtt-composer-error" role="alert" style={{ position: 'static' }}>
          {error}
        </div>
      )}
      {editing === 'new' && (
        <div className="vtt-scene-card vtt-scene-card-open">
          <SceneEditor sounds={allSounds} scene={undefined} onDone={done} />
        </div>
      )}
      {scenes.length === 0 && editing !== 'new' && (
        <span className="vtt-muted">No scenes yet.</span>
      )}
      {scenes.map((sc) => {
        const Icon = sceneIcon(sc.name);
        const on = activeScene === sc.id;
        const mine = !sc.shared;
        const isEditing = editing === sc.id;
        const expanded = open === sc.id || isEditing;
        return (
          <div key={sc.id} className={`vtt-scene-card${expanded ? ' vtt-scene-card-open' : ''}`}>
            <div className="vtt-set-item">
              <button
                type="button"
                className="vtt-scene-head"
                aria-expanded={expanded}
                title={expanded ? 'Hide the layers' : 'Show the layers'}
                onClick={() => setOpen(open === sc.id ? undefined : sc.id)}
              >
                <span className="vtt-set-ic">
                  <Icon size={15} aria-hidden />
                </span>
                <span className="vtt-set-label">
                  <span title={sc.name}>{sc.name}</span>
                  <small>
                    {sc.layers.length} {sc.layers.length === 1 ? 'layer' : 'layers'}
                    {sc.shared ? ', included' : ''}
                  </small>
                </span>
              </button>
              <ToolButton
                label={on ? `Stop ${sc.name}` : `Start ${sc.name}`}
                pressed={on}
                disabled={!on && !canPlay}
                onClick={() => (on ? onStop() : onStart(sc.id))}
              >
                {on ? <Square size={13} /> : <Play size={13} />}
              </ToolButton>
              {mine ? (
                <ToolButton
                  label={`Edit ${sc.name}`}
                  pressed={isEditing}
                  disabled={isEditing}
                  onClick={() => {
                    setOpen(undefined);
                    setEditing(sc.id);
                  }}
                >
                  <Pencil size={14} />
                </ToolButton>
              ) : (
                <ToolButton
                  label={
                    expanded ? `Hide the layers of ${sc.name}` : `View the layers of ${sc.name}`
                  }
                  pressed={expanded}
                  onClick={() => setOpen(expanded ? undefined : sc.id)}
                >
                  {expanded ? <EyeOff size={14} /> : <Eye size={14} />}
                </ToolButton>
              )}
            </div>
            {isEditing && <SceneEditor sounds={allSounds} scene={sc} onDone={done} />}
            {expanded && !isEditing && (
              <>
                <ul className="vtt-scene-layers">
                  {sc.layers.map((l) => (
                    <li key={l.id}>
                      <span
                        className="vtt-layer-kind"
                        title={l.mode === 'loop' ? 'Loops' : 'Random'}
                      >
                        {l.mode === 'loop' ? <Repeat size={12} /> : <Shuffle size={12} />}
                      </span>
                      <span className="vtt-layer-name">{soundName(l.soundId)}</span>
                      <small>
                        {l.mode === 'loop'
                          ? 'loop'
                          : `every ${l.minIntervalSec ?? '?'} to ${l.maxIntervalSec ?? '?'} s`}
                        , {Math.round(l.volume * 100)}%
                      </small>
                    </li>
                  ))}
                </ul>
                <div className="vtt-set-foot">
                  <ToolButton
                    label={`Duplicate ${sc.name} to make your own version`}
                    onClick={() => void duplicate(sc)}
                  >
                    <Copy size={14} />
                  </ToolButton>
                  {mine && (
                    <ToolButton label={`Delete ${sc.name}`} danger onClick={() => void remove(sc)}>
                      <Trash2 size={14} />
                    </ToolButton>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
