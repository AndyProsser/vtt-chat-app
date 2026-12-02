import { describe, expect, it } from 'vitest';

import { deviceDetails, deviceTitle } from '../../src/lib/account.js';

describe('device title and details', () => {
  it('calls the desktop app Desktop, including the older "Tray app" sessions', () => {
    expect(deviceTitle({ deviceLabel: 'Desktop' })).toBe('Desktop');
    expect(deviceTitle({ deviceLabel: 'Tray app (linux)' })).toBe('Desktop');
    expect(deviceTitle({ deviceLabel: 'Browser (connect page)' })).toBe('Browser (connect page)');
    expect(deviceTitle({ deviceLabel: null })).toBe('Unknown device');
  });

  it('puts what tells devices apart in one line, leaving out what is missing', () => {
    expect(
      deviceDetails({ deviceKind: 'iPhone', deviceOs: 'iOS 18', deviceBrowser: 'Safari 26' }),
    ).toBe('iPhone · iOS 18 · Safari 26');
    expect(deviceDetails({ deviceOs: 'Ubuntu 26.04', deviceKind: null, deviceBrowser: null })).toBe(
      'Ubuntu 26.04',
    );
    expect(deviceDetails({})).toBe('');
  });
});
