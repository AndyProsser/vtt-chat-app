import { create } from 'zustand';

/** The DM's last "ask to mute", kept so the notice can say whether it landed. One at a time is enough. */
interface MuteAskStore {
  ask: { userId: string; name: string; at: number } | null;
  start: (userId: string, name: string, at: number) => void;
  clear: () => void;
}

export const useMuteAskStore = create<MuteAskStore>((set) => ({
  ask: null,
  start: (userId, name, at) => set({ ask: { userId, name, at } }),
  clear: () => set((s) => (s.ask === null ? s : { ask: null })),
}));
