/**
 * Whether the webview is on screen. A hidden window must run no timers (STATE-AND-RESILIENCE.md).
 *
 * The page's own `visibilityState` covers most of it, but a webview does not always mark itself hidden when its
 * window is minimised (WebView2 depends on the host telling it; 24/7 review, 2026-12-12). So a minimised Tauri window
 * also counts as hidden, from `trackWindowMinimized`, which the app calls once at start.
 */
let minimized = false;
const minimizedListeners = new Set<() => void>();

export function isPageVisible(doc: Document = document): boolean {
  return doc.visibilityState !== 'hidden' && !minimized;
}

/** Calls `onChange` with the new visibility each time it flips; returns the unsubscribe. */
export function watchPageVisibility(
  doc: Document,
  onChange: (visible: boolean) => void,
): () => void {
  let last = isPageVisible(doc);
  const handler = () => {
    const now = isPageVisible(doc);
    if (now === last) return;
    last = now;
    onChange(now);
  };
  doc.addEventListener('visibilitychange', handler);
  minimizedListeners.add(handler);
  return () => {
    doc.removeEventListener('visibilitychange', handler);
    minimizedListeners.delete(handler);
  };
}

/** The two calls of a Tauri window this needs (`getCurrentWindow()` gives one). */
export interface MinimizableWindow {
  isMinimized(): Promise<boolean>;
  onResized(handler: () => void): Promise<() => void>;
}

/** Follows the window's minimised state; a minimise or restore is a resize to the window system. */
export async function trackWindowMinimized(win: MinimizableWindow): Promise<() => void> {
  const read = async () => {
    const now = await win.isMinimized().catch(() => false);
    if (now === minimized) return;
    minimized = now;
    for (const listener of [...minimizedListeners]) listener();
  };
  const unlisten = await win.onResized(() => void read());
  await read();
  return unlisten;
}
