/**
 * A logger for a background task's failures that never floods the log (second review, 2026-12-12). Reminders, the
 * D&D Beyond sync, the media sweepers and the notification relay used to swallow every error, so a broken mail server
 * or database meant reminders silently stopped. This logs the first failure, then at most one line per `everyMs`
 * (default an hour) while it goes on, with how many were not logged.
 */
export function failureLog(
  task: string,
  log: (line: string) => void = (line) => console.error(line),
  now: () => number = Date.now,
  everyMs = 3_600_000,
): (error: unknown) => void {
  let lastLogged = -Infinity;
  let missed = 0;
  return (error) => {
    const t = now();
    if (t - lastLogged < everyMs) {
      missed += 1;
      return;
    }
    const more = missed > 0 ? ` (and ${missed} more since the last line)` : '';
    log(
      `[backend] ${task} failed: ${error instanceof Error ? error.message : String(error)}${more}`,
    );
    lastLogged = t;
    missed = 0;
  };
}
