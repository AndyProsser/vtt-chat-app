import { describe, expect, it } from 'vitest';

import { failureLog } from '../../../src/lib/maintenance/failureLog.js';

describe('failureLog', () => {
  it('logs the first failure, then at most one an hour with a count', () => {
    let time = 0;
    const lines: string[] = [];
    const fail = failureLog(
      'reminders',
      (l) => lines.push(l),
      () => time,
    );
    fail(new Error('smtp down'));
    for (let i = 0; i < 59; i += 1) {
      time += 60_000;
      fail(new Error('smtp down'));
    }
    expect(lines).toEqual(['[backend] reminders failed: smtp down']);
    time += 60_000;
    fail(new Error('smtp down'));
    expect(lines[1]).toBe(
      '[backend] reminders failed: smtp down (and 59 more since the last line)',
    );
  });
});
