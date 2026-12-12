/**
 * Turns live events into data refreshes, gently (second review, 2026-12-12): a burst of events is one refresh, made
 * {@link RefreshGateOptions.delayMs} after the first, and while the window is hidden nothing is fetched at all: one
 * refresh is owed and made when it is shown again. A hidden panel then costs no requests and runs no timers.
 */
export interface RefreshGateOptions {
  reload: () => void;
  isVisible: () => boolean;
  delayMs: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface RefreshGate {
  /** A relevant event arrived. */
  poke(): void;
  /** The window became visible: make the refresh owed while it was hidden, if any. */
  shown(): void;
  dispose(): void;
}

export function createRefreshGate(options: RefreshGateOptions): RefreshGate {
  const setTimer = options.setTimer ?? ((fn, ms) => window.setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => window.clearTimeout(h as number));
  let timer: unknown;
  let owed = false;
  const fire = () => {
    timer = undefined;
    if (!options.isVisible()) {
      owed = true;
      return;
    }
    options.reload();
  };
  return {
    poke() {
      if (!options.isVisible()) {
        owed = true;
        return;
      }
      timer ??= setTimer(fire, options.delayMs);
    },
    shown() {
      if (!owed) return;
      owed = false;
      options.reload();
    },
    dispose() {
      if (timer !== undefined) clearTimer(timer);
      timer = undefined;
    },
  };
}
