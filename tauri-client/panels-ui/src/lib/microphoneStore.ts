import { create } from 'zustand';

interface MicrophoneStore {
  muted: boolean;
  /** Muted because the DM asked, and not unmuted since (the Rust core clears it the moment the player unmutes). */
  requested: boolean;
  applyMic: (mic: { muted: boolean; requested?: boolean | undefined }) => void;
}

/**
 * Domain state — a cache of `rust-livekit`'s microphone gate, mirroring the `livekit:microphone`
 * event. Kept out of `useLiveKitStore` because it changes on every push-to-talk press: folding
 * it in would make the participant list re-render on each keypress, which is exactly the churn
 * docs/architecture/STATE-AND-RESILIENCE.md exists to prevent.
 *
 * `applyMic` replaces wholesale and is a no-op when nothing changed, so the repeated
 * events both hotkey delivery paths can produce don't wake subscribers needlessly.
 */
export const useMicrophoneStore = create<MicrophoneStore>((set) => ({
  muted: true,
  requested: false,
  applyMic: ({ muted, requested }) =>
    set((state) => {
      const asked = requested === true;
      return state.muted === muted && state.requested === asked
        ? state
        : { muted, requested: asked };
    }),
}));
