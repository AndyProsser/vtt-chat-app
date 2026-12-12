import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { RecordingState, type RecordingChange } from '../../../src/lib/recording/recordingState.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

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
let dm: string;
let campaign: string;
let recording: RecordingState;
let saved: RecordingChange[];
let announced: RecordingChange[];
let failSave: boolean;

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

beforeEach(async () => {
  recording = new RecordingState();
  saved = [];
  announced = [];
  failSave = false;
  const app = createApp({
    config: CONFIG,
    store: await backend.reset(),
    recording,
    persistRecording: async (change) => {
      if (failSave) throw new Error('database down');
      saved.push(change);
    },
    realtime: {
      revokeSession: () => undefined,
      announceRosterChanged: () => undefined,
      announceRecording: (change) => void announced.push(change),
    },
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

describe('recording changes are saved before they count', () => {
  it('saves, then announces', async () => {
    const res = await call('POST', `/api/campaigns/${campaign}/recording`, dm, { action: 'start' });
    expect(res.status).toBe(200);
    expect(saved.map((c) => c.event)).toEqual(['STARTED']);
    expect(announced.map((c) => c.event)).toEqual(['STARTED']);
  });

  it('refuses a change it could not save: nothing announced, nothing changed', async () => {
    await call('POST', `/api/campaigns/${campaign}/recording`, dm, { action: 'start' });
    failSave = true;
    const res = await call('POST', `/api/campaigns/${campaign}/recording`, dm, { action: 'pause' });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(recording.current(campaign)?.status).toBe('IN-PROGRESS');
    expect(announced.map((c) => c.event)).toEqual(['STARTED']);
  });
});
