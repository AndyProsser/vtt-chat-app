import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import { MemoryJobQueue, MemoryRecordsStore } from '@vtt-chat-app/ai';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { UsageCounter } from '../../../src/lib/usage/usageCounter.js';
import { MemoryUsageStore } from '../../../src/lib/usage/usageStore.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const CONFIG: BackendConfig = {
  port: 0,
  liveKitUrl: 'ws://livekit.test',
  liveKitApiKey: 'k',
  liveKitApiSecret: 's',
  databaseUrl: undefined,
  valkeyUrl: undefined,
  recordingsDir: undefined,
  liveKitApiUrl: 'http://livekit.test',
  webDir: undefined,
  clientDownloads: {},
};

let server: Server;
let base: string;
let usage: MemoryUsageStore;
let counter: UsageCounter;
let on = true;
let clock = Date.now();

async function call(method: string, path: string, token?: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}
const report = async () => {
  await counter.flush();
  return (await usage.report({ since: '2000-01-01' })).map((r) => [r.feature, r.uses, r.people]);
};

let dm: string;
let campaign: string;

beforeEach(async () => {
  on = true;
  clock = Date.now();
  usage = new MemoryUsageStore();
  counter = new UsageCounter({ store: usage, enabled: async () => on, now: () => clock });
  const app = createApp({
    config: CONFIG,
    store: await backend.reset(),
    records: new MemoryRecordsStore(),
    jobs: new MemoryJobQueue(),
    usage: counter,
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { body } = await call('POST', '/api/auth/register', undefined, {
    email: 'dm@example.com',
    displayName: 'dm',
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  dm = body.sessionToken;
  campaign = (await call('POST', '/api/campaigns', dm, { name: 'Strahd' })).body.campaign.id;
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('counting requests', () => {
  it('counts a listed request that succeeded, by the campaign and the account', async () => {
    await call('GET', `/api/campaigns/${campaign}/recordings/search?q=osric`, dm);
    await call('GET', `/api/campaigns/${campaign}/recordings/search?q=osric`, dm);
    const rows = await report();
    expect(rows).toEqual(
      expect.arrayContaining([
        ['campaign.create', 1, 1],
        ['history.search', 2, 1],
      ]),
    );
  });

  it('counts a search that found nothing as one, and never keeps what was searched for', async () => {
    await call('GET', `/api/campaigns/${campaign}/recordings/search?q=zzzsecretword`, dm);
    const rows = await report();
    expect(rows.map((r) => r[0])).toContain('history.search.empty');
    expect(JSON.stringify(await usage.report({ since: '2000-01-01' }))).not.toContain('secretword');
  });

  it('does not count a request that failed, or one that is not listed', async () => {
    await call('GET', `/api/campaigns/${campaign}/recordings/search?q=osric`, 'not-a-token');
    await call('GET', `/api/campaigns/${campaign}/members`, dm);
    await call('GET', '/api/health');
    expect((await report()).map((r) => r[0])).toEqual(['campaign.create']);
  });

  it('counts a recording action by its name', async () => {
    await call('POST', `/api/campaigns/${campaign}/recording`, dm, { action: 'start' });
    expect((await report()).map((r) => r[0])).toContain('recording.start');
  });

  it('counts nothing while switched off', async () => {
    // The setting is read once a minute, so the change shows after one.
    on = false;
    clock += 61_000;
    await call('GET', `/api/campaigns/${campaign}/recordings/search?q=osric`, dm);
    // Switching off also drops what was waiting to be written.
    expect(await report()).toEqual([]);
  });
});
