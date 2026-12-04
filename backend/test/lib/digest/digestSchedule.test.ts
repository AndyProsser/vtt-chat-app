import { describe, expect, it } from 'vitest';

import { lastSlot, parseDay } from '../../../src/lib/digest/digestSchedule.js';

// Local-time dates, so the test holds in any server time zone.
const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime();

describe('the digest slot', () => {
  // 2026-12-04 is a Friday.
  it('is this Friday 08:00 once it has passed', () => {
    expect(lastSlot(at(2026, 12, 4, 9), 5, 8)).toBe(at(2026, 12, 4, 8));
    expect(lastSlot(at(2026, 12, 4, 8), 5, 8)).toBe(at(2026, 12, 4, 8));
  });
  it('is last Friday before 08:00 on Friday, and all through the week after', () => {
    expect(lastSlot(at(2026, 12, 4, 7, 59), 5, 8)).toBe(at(2026, 11, 27, 8));
    expect(lastSlot(at(2026, 12, 8, 12), 5, 8)).toBe(at(2026, 12, 4, 8));
    expect(lastSlot(at(2026, 12, 10, 23, 59), 5, 8)).toBe(at(2026, 12, 4, 8));
  });
  it('reads a day by name or number, and falls back to Friday', () => {
    expect(parseDay('Monday')).toBe(1);
    expect(parseDay('sun')).toBe(0);
    expect(parseDay('3')).toBe(3);
    expect(parseDay(undefined)).toBe(5);
    expect(parseDay('someday')).toBe(5);
    expect(parseDay('9')).toBe(5);
  });
});
