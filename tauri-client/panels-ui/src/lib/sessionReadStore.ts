import { create } from 'zustand';

/**
 * A counter the History panel bumps when it changes a read mark, so the History icon (a separate part of the window,
 * with its own copy of the list) fetches the unread count again.
 */
export const useSessionReads = create<{ rev: number; bump: () => void }>((set) => ({
  rev: 0,
  bump: () => set((s) => ({ rev: s.rev + 1 })),
}));
