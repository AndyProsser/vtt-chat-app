import { create } from 'zustand';

import { voiceCatalog as fetchCatalog } from './tauriBridge.js';

/** A character voice as the panels show it: no sound settings, just how to list and describe it. */
export interface CharacterVoice {
  name: string;
  label: string;
  /** A lucide icon name, matched in `components/voiceInfo.ts`. */
  icon: string;
  tip: string;
}

/** A tone preset (how your own voice is shaped for the table). */
export interface ToneChoice {
  name: string;
  label: string;
  hint: string;
}

/** Everything the app knows about voices. The list lives in `rust-livekit/voices.json`; the panels keep no copy. */
export interface VoiceCatalog {
  /** The first is `normal`: no effect. */
  characters: CharacterVoice[];
  /** The first is `off`. */
  tones: ToneChoice[];
  /** The tone a new install starts with. */
  defaultTone: string;
}

/** The voice that means "no effect". The catalogue always lists it first. */
export const NORMAL_VOICE = 'normal';

interface VoiceCatalogStore {
  catalog: VoiceCatalog | null;
  loading: boolean;
  /** Fetches the catalogue once; a failed fetch is tried again on the next call. */
  load: () => Promise<void>;
}

/** Domain state: a cache of the app's voice list, read once because it cannot change while the app runs. */
export const useVoiceCatalogStore = create<VoiceCatalogStore>((set, get) => ({
  catalog: null,
  loading: false,
  load: async () => {
    if (get().catalog || get().loading) return;
    set({ loading: true });
    try {
      set({ catalog: await fetchCatalog(), loading: false });
    } catch {
      set({ loading: false });
    }
  },
}));

export const toneLabel = (catalog: VoiceCatalog | null, name: string): string =>
  catalog?.tones.find((t) => t.name === name)?.label ?? name;

export const toneHint = (catalog: VoiceCatalog | null, name: string): string =>
  catalog?.tones.find((t) => t.name === name)?.hint ?? '';
