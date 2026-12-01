import { useEffect, useState } from 'react';

import { parseActiveScene } from '../lib/activeScene.js';
import { onSyncEvent } from '../lib/tauriBridge.js';
import { STORAGE_KEYS } from '../consts/storage.js';

function read(): string | undefined {
  try {
    return parseActiveScene(localStorage.getItem(STORAGE_KEYS.activeScene), Date.now());
  } catch {
    return undefined;
  }
}

function write(sceneId: string | undefined) {
  try {
    if (sceneId)
      localStorage.setItem(STORAGE_KEYS.activeScene, JSON.stringify({ sceneId, at: Date.now() }));
    else localStorage.removeItem(STORAGE_KEYS.activeScene);
  } catch {
    /* remembering is a convenience */
  }
}

/**
 * The id of the scene playing now, from the server's `scene.started` / `scene.stopped` events. Each window
 * saves what it hears, so a window opened mid-scene (the soundboard panel) starts from the last known scene
 * and follows the other windows through `storage`.
 */
export function useActiveScene(): string | undefined {
  const [sceneId, setSceneId] = useState<string | undefined>(read);
  useEffect(() => {
    const unlisten = onSyncEvent((e) => {
      if (e.t === 'scene.started') {
        const id = (e.d as { sceneId?: unknown } | undefined)?.sceneId;
        const next = typeof id === 'string' ? id : undefined;
        write(next);
        setSceneId(next);
      } else if (e.t === 'scene.stopped') {
        write(undefined);
        setSceneId(undefined);
      }
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS.activeScene) setSceneId(read());
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      void unlisten.then((fn) => fn());
    };
  }, []);
  return sceneId;
}
