/** The part of a Valkey client this needs: its connection events. */
export interface ValkeyEvents {
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'ready', listener: () => void): unknown;
}

/**
 * Logs a Valkey outage without flooding the log (24/7 review, 2026-12-12). The client retries on its own and raises an
 * error on every failed try; with no listener each one is printed as "Unhandled error event". This logs the first,
 * then at most one a minute while it lasts, and a line when the connection is back.
 */
export function logValkeyOutages(
  client: ValkeyEvents,
  log: (line: string) => void = (line) => console.error(line),
  now: () => number = Date.now,
  every = 60_000,
): void {
  let downSince: number | undefined;
  let lastLogged = -Infinity;
  let missed = 0;
  client.on('error', (error) => {
    const t = now();
    downSince ??= t;
    if (t - lastLogged < every) {
      missed += 1;
      return;
    }
    const more = missed > 0 ? ` (and ${missed} more since the last line)` : '';
    log(`[backend] Valkey connection error: ${error.message}${more}`);
    lastLogged = t;
    missed = 0;
  });
  client.on('ready', () => {
    if (downSince === undefined) return;
    log(`[backend] Valkey connection is back after ${Math.round((now() - downSince) / 1000)} s`);
    downSince = undefined;
    lastLogged = -Infinity;
    missed = 0;
  });
}
