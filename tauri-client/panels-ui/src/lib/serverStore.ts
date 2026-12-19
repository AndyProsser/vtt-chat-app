import { create } from 'zustand';

/** Whether the server has been out of reach long enough to say so (see `createLinkWatch`). */
export const useServerStore = create<{ down: boolean; setDown: (down: boolean) => void }>(
  (set) => ({
    down: false,
    setDown: (down) => set((state) => (state.down === down ? state : { down })),
  }),
);
