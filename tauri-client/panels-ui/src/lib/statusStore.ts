import { create } from 'zustand';

export type Status = 'online' | 'away' | 'offline';

interface StatusStore {
  status: Status;
  /** Why voice did not connect, for this player only (the server is not told); null when there is no problem. */
  voiceProblem: string | null;
  applyStatus: (status: Status) => void;
  applyVoiceProblem: (problem: string | null) => void;
}

/**
 * The player's own status, mirroring the Rust core's `status:changed` event. Every launch starts Offline:
 * the app never joins voice by itself. A no-op when unchanged, so repeated events wake nobody.
 */
export const useStatusStore = create<StatusStore>((set) => ({
  status: 'offline',
  voiceProblem: null,
  applyStatus: (status) => set((state) => (state.status === status ? state : { status })),
  applyVoiceProblem: (voiceProblem) =>
    set((state) => (state.voiceProblem === voiceProblem ? state : { voiceProblem })),
}));
