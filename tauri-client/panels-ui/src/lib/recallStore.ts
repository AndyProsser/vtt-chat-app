import { create } from 'zustand';

/** Recall's state for this table (0.8.0, row 3): absent for a player, or a server without Recall. */
export type RecallState = 'off' | 'learning' | 'ready';

interface RecallStore {
  state: RecallState | null;
  setState: (state: RecallState | null) => void;
}

export const useRecallStore = create<RecallStore>((set) => ({
  state: null,
  setState: (state) => set({ state }),
}));

const STATES: readonly RecallState[] = ['off', 'learning', 'ready'];

/** What a forwarded event says about Recall: a snapshot (DM only carries `recall`) or `recall.state`. */
export function recallStateFrom(event: { t: string; d?: unknown }): RecallState | null | undefined {
  const d = (event.d ?? {}) as { recall?: unknown; state?: unknown };
  const pick = (v: unknown) => STATES.find((s) => s === v) ?? null;
  if (event.t === 'snapshot') return pick(d.recall);
  if (event.t === 'recall.state') return pick(d.state);
  return undefined;
}
