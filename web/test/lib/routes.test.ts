import { describe, expect, it } from 'vitest';

import { resolveRoute } from '../../src/lib/routes.js';

describe('resolveRoute', () => {
  it('knows the real pages, with or without a trailing slash', () => {
    expect(resolveRoute('/')).toBe('landing');
    expect(resolveRoute('')).toBe('landing');
    expect(resolveRoute('/download/')).toBe('download');
    expect(resolveRoute('/full-app')).toBe('full-app');
    expect(resolveRoute('/connect')).toBe('connect');
    expect(resolveRoute('/account/')).toBe('account');
    expect(resolveRoute('/email-signin')).toBe('email-signin');
    expect(resolveRoute('/reset-password/')).toBe('reset-password');
  });

  it('knows the help pages, the operator’s one unlisted', () => {
    expect(resolveRoute('/help')).toBe('help');
    expect(resolveRoute('/help/')).toBe('help');
    expect(resolveRoute('/help/operator')).toBe('operator-help');
    expect(resolveRoute('/help/guides/PLAYER-GUIDE.md')).toBe('not-found');
  });

  it('treats /join and /join/<code> as the join page', () => {
    expect(resolveRoute('/join')).toBe('join');
    expect(resolveRoute('/join/ABCD-1234')).toBe('join');
  });

  it('shows not-found for everything else, including look-alikes', () => {
    expect(resolveRoute('/nope')).toBe('not-found');
    expect(resolveRoute('/joined')).toBe('not-found');
    expect(resolveRoute('/download/extra')).toBe('not-found');
    expect(resolveRoute('/account/x')).toBe('not-found');
    expect(resolveRoute('/wp-login.php')).toBe('not-found');
  });
});
