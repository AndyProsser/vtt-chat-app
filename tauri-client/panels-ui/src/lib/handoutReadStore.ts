import { create } from 'zustand';

/**
 * A counter the Handouts panel bumps when it changes a read mark, so the Handouts icon (a separate part of the
 * window, with its own copy of the list) fetches the unread count again. The same shape as the History one.
 */
export const useHandoutReads = create<{ rev: number; bump: () => void }>((set) => ({
  rev: 0,
  bump: () => set((s) => ({ rev: s.rev + 1 })),
}));
