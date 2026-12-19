/** How long the server must be out of reach before the screen says so: long enough that a brief drop goes unseen. */
export const SERVER_DOWN_GRACE_MS = 10_000;

/**
 * Turns "connected / not connected" reports into "the server is down", for both apps. `onChange` is called only when
 * that answer changes.
 */
export function createLinkWatch(
  onChange: (down: boolean) => void,
  graceMs = SERVER_DOWN_GRACE_MS,
): { report: (connected: boolean) => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let down = false;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    report(connected) {
      if (connected) {
        stop();
        if (down) onChange((down = false));
      } else if (!down && timer === undefined) {
        timer = setTimeout(() => {
          timer = undefined;
          onChange((down = true));
        }, graceMs);
      }
    },
    stop,
  };
}
