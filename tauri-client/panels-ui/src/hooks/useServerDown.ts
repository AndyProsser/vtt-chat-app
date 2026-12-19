import { useServerStore } from '../lib/serverStore.js';

export const useServerDown = (): boolean => useServerStore((s) => s.down);
