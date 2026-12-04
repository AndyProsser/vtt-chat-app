import { useTableStore } from '../lib/tableStore.js';

/** Whether a private talk is running at the table (anyone's): the DM's effects are off while it lasts. */
export function useAsideOn(): boolean {
  return useTableStore((s) => s.parties.aside != null);
}
