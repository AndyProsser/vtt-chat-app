/** A remembered scene is trusted for this long: a table that ends its session stops its scene, but this window may never hear it. */
export const ACTIVE_SCENE_TTL_MS = 6 * 60 * 60 * 1000;

export interface StoredScene {
  sceneId: string;
  at: number;
}

/** The scene id saved by whichever window last heard the server, if it is recent enough to believe. */
export function parseActiveScene(raw: string | null, now: number): string | undefined {
  try {
    const v: unknown = raw ? JSON.parse(raw) : undefined;
    if (typeof v !== 'object' || v === null) return undefined;
    const { sceneId, at } = v as Partial<StoredScene>;
    return typeof sceneId === 'string' && typeof at === 'number' && now - at < ACTIVE_SCENE_TTL_MS
      ? sceneId
      : undefined;
  } catch {
    return undefined;
  }
}
