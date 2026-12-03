import { describe, expect, it } from 'vitest';

import { updateRequired, updateRequiredText } from '../../src/lib/updateRequired.js';
import type { VersionCheck } from '../../src/lib/tauriBridge.js';

const check = (
  relation: VersionCheck['relation'],
  app = '0.6.7',
  server: string | null = '0.7.0-dev.1',
): VersionCheck => ({ appVersion: app, serverVersion: server, relation });

describe('updateRequired', () => {
  it('blocks when the app is older, newer, or the server refused it', () => {
    expect(updateRequired(check('appOlder'), false)).toBe('older');
    expect(updateRequired(check('appNewer', '0.8.0', '0.7.0'), false)).toBe('newer');
    expect(updateRequired(check('match'), true)).toBe('refused');
  });
  it('an older app stays "older" when the server also refused it', () => {
    expect(updateRequired(check('appOlder'), true)).toBe('older');
  });
  it.each(['match', 'patchDiffers', 'unknown'] as const)('is quiet for %s', (r) => {
    expect(updateRequired(check(r), false)).toBeUndefined();
  });
  it('is quiet before the first check and with no server version', () => {
    expect(updateRequired(undefined, false)).toBeUndefined();
    expect(updateRequired(check('appOlder', '0.6.7', null), false)).toBeUndefined();
  });
});

describe('updateRequiredText', () => {
  it('names plain versions without the -dev suffix', () => {
    expect(updateRequiredText('older', check('appOlder'))).toBe(
      'Your server runs 0.7.0 and this app is 0.6.7. Update the app to carry on.',
    );
  });
  it('tells a player to ask their operator when the app is newer', () => {
    expect(updateRequiredText('newer', check('appNewer', '0.8.0', '0.7.0'))).toBe(
      'This app (0.8.0) is newer than your server (0.7.0). Ask whoever runs your server to update it.',
    );
  });
  it('speaks without versions when the server refused the app', () => {
    expect(updateRequiredText('refused', undefined)).toBe(
      'Your server and this app speak different versions. Update the app to reconnect.',
    );
  });
});
