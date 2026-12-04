import { afterAll, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

// The real Postgres when TEST_DATABASE_URL is set, so the column and its default are exercised too.
const backend = await openTestBackend();
afterAll(() => backend.close());

describe('opting in to the digest', () => {
  it('a new account starts off, and turning it on starts the clock but turning it off does not move it', async () => {
    const store = await backend.reset();
    const accounts = new AccountService({ store });
    const ann = await accounts.register({
      email: 'ann@example.com',
      displayName: 'Ann',
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    expect(ann.emailDigest).toBe(false);
    expect(ann.lastDigestAt ?? null).toBeNull();
    const before = Date.now();
    const on = await accounts.updateProfile(ann.id, { emailDigest: true });
    expect(on.lastDigestAt).toBeGreaterThanOrEqual(before);
    const off = await accounts.updateProfile(ann.id, { emailDigest: false });
    expect(off.emailDigest).toBe(false);
    expect(off.lastDigestAt).toBe(on.lastDigestAt);
    // Saying "on" again when it is already on must not reset the clock.
    const again = await accounts.updateProfile(ann.id, { emailDigest: true });
    const same = await accounts.updateProfile(ann.id, { emailDigest: true });
    expect(same.lastDigestAt).toBe(again.lastDigestAt);
  });

  it('survives a round trip through the store', async () => {
    const store = await backend.reset();
    const accounts = new AccountService({ store });
    const ann = await accounts.register({
      email: 'ann@example.com',
      displayName: 'Ann',
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    const on = await accounts.updateProfile(ann.id, { emailDigest: true });
    const back = await store.getUser(ann.id);
    expect(back?.emailDigest).toBe(true);
    expect(back?.lastDigestAt).toBe(on.lastDigestAt);
  });
});
