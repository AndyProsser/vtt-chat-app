/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON bodies */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { MemoryMediaStorage } from '../../../src/lib/media/mediaStorage.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import { PostgresTableStore } from '../../../src/lib/table/postgresTableStore.js';
import type { TableStore } from '../../../src/lib/table/tableStore.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const CONFIG: BackendConfig = {
  port: 0,
  liveKitUrl: 'ws://lk.test',
  liveKitApiKey: 'k',
  liveKitApiSecret: 's',
  databaseUrl: undefined,
  valkeyUrl: undefined,
  recordingsDir: undefined,
  mediaDir: undefined,
  liveKitApiUrl: 'http://lk.test',
  webDir: undefined,
  clientDownloads: {},
};

let server: Server;
let base: string;
let table: TableStore;
let media: MemoryMediaStorage;
let shown: any[];
let welcomed: any[];
let removed: any[];
let changed: any[];
let dm: { id: string; token: string };
let alice: { id: string; token: string };
let bob: { id: string; token: string };
let outsider: { id: string; token: string };
let campaign: string;

async function call(method: string, path: string, token?: string, body?: unknown, raw?: Buffer) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(raw ? { 'Content-Type': 'image/png' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(raw
      ? { body: new Uint8Array(raw) }
      : body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
  });
  const type = response.headers.get('content-type') ?? '';
  const buf = Buffer.from(await response.arrayBuffer());
  return {
    status: response.status,
    headers: response.headers,
    bytes: buf,
    body: type.includes('json') && buf.length ? JSON.parse(buf.toString()) : undefined,
  };
}

async function person(name: string) {
  const { body } = await call('POST', '/api/auth/register', undefined, {
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  return { id: body.user.id as string, token: body.sessionToken as string };
}

beforeEach(async () => {
  const store = await backend.reset();
  table =
    backend.kind === 'postgres' && backend.pool
      ? new PostgresTableStore(backend.pool)
      : new MemoryTableStore();
  media = new MemoryMediaStorage();
  shown = [];
  welcomed = [];
  removed = [];
  changed = [];
  const app = createApp({
    config: CONFIG,
    store,
    table,
    media,
    realtime: {
      revokeSession() {},
      announceRosterChanged() {},
      announceRecording() {},
      announceHandoutShown: (c, h, a, dmIds) => shown.push({ c, id: h.id, a, dmIds }),
      announceHandoutRemoved: (c, id) => removed.push({ c, id }),
      announceWelcome: async (c, to, line) => void welcomed.push({ c, to, line }),
      announceHandoutChanged: (c, h, dmIds) =>
        changed.push({ c, id: h.id, v: h.visibility, dmIds }),
    },
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dm = await person('dm');
  alice = await person('alice');
  bob = await person('bob');
  outsider = await person('outsider');
  campaign = (await call('POST', '/api/campaigns', dm.token, { name: 'A' })).body.campaign.id;
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const W = () => `/api/campaigns/${campaign}/welcome`;
const joinTable = async (p: { token: string }) => {
  const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
  return call('POST', '/api/campaigns/join', p.token, { code });
};

describe('the welcome routes', () => {
  it('are the DM’s alone', async () => {
    await joinTable(alice);
    for (const [method, path, body] of [
      ['GET', W(), undefined],
      ['PUT', W(), { note: 'x' }],
      ['POST', `${W()}/send`, {}],
      ['POST', `${W()}/handout`, { title: 'T', text: 'x' }],
    ] as const) {
      expect((await call(method, path, alice.token, body)).status, `${method} ${path}`).toBe(403);
      expect((await call(method, path, outsider.token, body)).status, `${method} ${path}`).toBe(
        403,
      );
      expect((await call(method, path, undefined, body)).status, `${method} ${path}`).toBe(401);
    }
  });

  it('saving the note sends it to the players who joined before, and tells the screen how many', async () => {
    await joinTable(alice);
    await joinTable(bob);
    expect((await call('GET', W(), dm.token)).body).toEqual({
      note: '',
      handout: null,
      sentTo: 0,
      players: 2,
    });
    const saved = await call('PUT', W(), dm.token, { note: 'Welcome!' });
    expect(saved.body).toMatchObject({ note: 'Welcome!', sentTo: 2, players: 2 });
    expect(welcomed.flatMap((w) => w.to).sort()).toEqual([alice.id, bob.id].sort());
    expect((await call('PUT', W(), dm.token, { note: 'x'.repeat(4001) })).status).toBe(400);
  });

  it('both join routes welcome a new player after the membership is committed', async () => {
    await call('PUT', W(), dm.token, { note: 'Hello' });
    expect((await joinTable(alice)).status).toBe(201);
    expect(welcomed.map((w) => w.to)).toEqual([[alice.id]]);
    // The approved-request path.
    await call('PATCH', `/api/campaigns/${campaign}`, dm.token, { allowJoin: true });
    const asked = await call('POST', `/api/campaigns/${campaign}/join-requests`, bob.token, {});
    expect(asked.status).toBe(202);
    const [pending] = (await call('GET', `/api/campaigns/${campaign}/join-requests`, dm.token)).body
      .requests;
    await call(
      'POST',
      `/api/campaigns/${campaign}/join-requests/${pending.id}/decision`,
      dm.token,
      { approve: true },
    );
    expect(welcomed.map((w) => w.to)).toEqual([[alice.id], [bob.id]]);
  });

  it('makes the handout, shows it to everyone, and refuses a second without replace', async () => {
    await joinTable(alice);
    const made = await call('POST', `${W()}/handout`, dm.token, {
      title: 'Rules',
      text: 'Be kind',
    });
    expect(made.status).toBe(201);
    expect(made.body.handout).toMatchObject({ title: 'Rules', welcome: true, visibility: 'all' });
    await vi.waitFor(() =>
      expect(shown.at(-1)).toMatchObject({ c: campaign, id: made.body.handout.id }),
    );
    expect(shown.at(-1).a.everyone).toBe(true);
    const again = await call('POST', `${W()}/handout`, dm.token, { title: 'Two', text: 'b' });
    expect(again.status).toBe(409);
    const swapped = await call('POST', `${W()}/handout`, dm.token, {
      title: 'Two',
      text: 'b',
      replace: true,
    });
    expect(swapped.status).toBe(201);
    expect(removed.at(-1)).toMatchObject({ id: made.body.handout.id });
    expect((await call('GET', W(), dm.token)).body.handout.id).toBe(swapped.body.handout.id);
  });

  it('send again whispers every current player', async () => {
    await joinTable(alice);
    await call('PUT', W(), dm.token, { note: 'Hello' });
    welcomed = [];
    expect((await call('POST', `${W()}/send`, dm.token, {})).body).toEqual({ sentTo: 1 });
    expect(welcomed.flatMap((w) => w.to)).toEqual([alice.id]);
  });

  it('shows a player the welcome handout pinned and never archived, and refuses to change that', async () => {
    await joinTable(alice);
    const id = (await call('POST', `${W()}/handout`, dm.token, { title: 'R', text: 'x' })).body
      .handout.id;
    const mine = (await call('GET', `/api/campaigns/${campaign}/handouts`, alice.token)).body
      .handouts[0];
    expect(mine).toMatchObject({ id, welcome: true, pinned: true, archived: false });
    const H = `/api/campaigns/${campaign}/handouts/${id}`;
    expect((await call('PUT', `${H}/me`, alice.token, { pinned: false })).status).toBe(409);
    expect((await call('PUT', `${H}/me`, alice.token, { archived: true })).status).toBe(409);
    expect((await call('POST', `${H}/show`, dm.token, { to: 'all' })).status).toBe(409);
    expect((await call('POST', `${H}/hide`, dm.token, {})).status).toBe(409);
    // The DM may still fix its text.
    expect((await call('PATCH', H, dm.token, { text: 'y' })).status).toBe(200);
  });
});
