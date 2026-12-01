import { useEffect } from 'react';

import { useVoiceCatalogStore, type VoiceCatalog } from '../lib/voiceCatalog.js';

/** The app's voices and tone presets, or `null` for the moment before the app has answered. */
export function useVoiceCatalog(): VoiceCatalog | null {
  const catalog = useVoiceCatalogStore((s) => s.catalog);
  const load = useVoiceCatalogStore((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return catalog;
}
