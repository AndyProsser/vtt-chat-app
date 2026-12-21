/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON bodies */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import sharp from 'sharp';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MAX_CAMPAIGN_HANDOUT_BYTES, MAX_HANDOUT_BYTES } from '../../../src/consts/index.js';
import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import {
  DiskMediaStorage,
  MemoryMediaStorage,
  detectMedia,
} from '../../../src/lib/media/mediaStorage.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { previewId } from '../../../src/lib/media/handoutPreview.js';
import { HandoutMediaSweeper } from '../../../src/lib/media/handoutMediaSweeper.js';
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

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 7),
]);
const PDF = Buffer.from('%PDF-1.7\n%…\n');

let server: Server;
let base: string;
let table: TableStore;
let media: MemoryMediaStorage;
let shown: any[];
let removed: any[];
let changed: any[];
let dm: { id: string; token: string };
let alice: { id: string; token: string };
let bob: { id: string; token: string };
let outsider: { id: string; token: string };
let campaign: string;
let other: string;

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

const upload = (token: string, c = campaign, q = 'title=Map&kind=map&name=m.png', file = PNG) =>
  call('POST', `/api/campaigns/${c}/handouts/upload?${q}`, token, undefined, file);

beforeEach(async () => {
  const store = await backend.reset();
  table =
    backend.kind === 'postgres' && backend.pool
      ? new PostgresTableStore(backend.pool)
      : new MemoryTableStore();
  media = new MemoryMediaStorage();
  shown = [];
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
  other = (await call('POST', '/api/campaigns', dm.token, { name: 'B' })).body.campaign.id;
  const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
  for (const p of [alice, bob]) await call('POST', '/api/campaigns/join', p.token, { code });
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('drafts and showing', () => {
  it('a new handout is a DM-only draft: players can neither list it, open it nor fetch its file', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts`, alice.token)).body.handouts,
    ).toEqual([]);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}`, alice.token)).status,
    ).toBe(404);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}/file`, alice.token)).status,
    ).toBe(404);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts`, dm.token)).body.handouts,
    ).toHaveLength(1);
  });

  it('showing to everyone lets every member list and download it, with inert headers', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    expect(
      (
        await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, {
          to: 'all',
        })
      ).status,
    ).toBe(200);
    for (const p of [alice, bob]) {
      const file = await call('GET', `/api/campaigns/${campaign}/handouts/${id}/file`, p.token);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('image/png');
      expect(file.headers.get('x-content-type-options')).toBe('nosniff');
      expect(file.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(file.bytes.equals(PNG)).toBe(true);
    }
    expect(shown).toEqual([
      { c: campaign, id, a: { everyone: true, userIds: [] }, dmIds: [dm.id] },
    ]);
  });

  it('showing to chosen players reaches only them (and the DM), live and by API', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, {
      to: [bob.id],
    });
    expect((await call('GET', `/api/campaigns/${campaign}/handouts/${id}`, bob.token)).status).toBe(
      200,
    );
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}`, alice.token)).status,
    ).toBe(404);
    expect(shown[0].a).toEqual({ everyone: false, userIds: [bob.id] });
  });

  const H = (id: string) => `/api/campaigns/${campaign}/handouts/${id}`;
  const showAll = async (id: string) => call('POST', `${H(id)}/show`, dm.token, { to: 'all' });
  const mine = async (token: string, id: string) => (await call('GET', H(id), token)).body.handout;

  it('keeps tags the DM sets, lowercased, de-duplicated, without # and capped', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    const r = await call('PATCH', H(id), dm.token, {
      tags: ['#Maps', 'maps', 'Act 1', ' ', ...Array.from({ length: 12 }, (_, i) => `t${i}`)],
    });
    expect(r.status).toBe(200);
    expect(r.body.handout.tags).toEqual(['maps', 'act 1', 't0', 't1', 't2', 't3', 't4', 't5']);
    expect((await call('PATCH', H(id), alice.token, { tags: ['x'] })).status).toBe(403);
    expect((await call('PATCH', H(id), dm.token, { tags: ['x'.repeat(25)] })).status).toBe(400);
  });

  it('pins and archives per person, only for a handout you may see', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await showAll(id);
    expect(
      (await call('PUT', `${H(id)}/me`, alice.token, { pinned: true, archived: false })).status,
    ).toBe(200);
    expect(await mine(alice.token, id)).toMatchObject({ pinned: true, archived: false });
    expect(await mine(bob.token, id)).toMatchObject({ pinned: false, archived: false });
    expect(await mine(dm.token, id)).toMatchObject({ pinned: false, archived: false });
    await call('PUT', `${H(id)}/me`, alice.token, { archived: true });
    expect(await mine(alice.token, id)).toMatchObject({ pinned: true, archived: true });
    const list = (await call('GET', `/api/campaigns/${campaign}/handouts`, alice.token)).body;
    expect(list.handouts[0]).toMatchObject({ pinned: true, archived: true });

    const draft = (await upload(dm.token)).body.handout.id;
    expect((await call('PUT', `${H(draft)}/me`, alice.token, { pinned: true })).status).toBe(404);
  });

  it('a shared handout is unread for a player until they read it, and always read for the DM', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await showAll(id);
    expect(await mine(alice.token, id)).toMatchObject({ read: false });
    expect(await mine(dm.token, id)).toMatchObject({ read: true });
    expect((await call('POST', `${H(id)}/read`, alice.token)).status).toBe(204);
    expect(await mine(alice.token, id)).toMatchObject({ read: true });
    // Per person, and idempotent.
    expect(await mine(bob.token, id)).toMatchObject({ read: false });
    expect((await call('POST', `${H(id)}/read`, alice.token)).status).toBe(204);
    const list = (await call('GET', `/api/campaigns/${campaign}/handouts`, alice.token)).body;
    expect(list.handouts[0]).toMatchObject({ read: true });
  });

  it('marks a handout unread again, and keeps pins and archive when it does', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await showAll(id);
    await call('PUT', `${H(id)}/me`, alice.token, { pinned: true });
    await call('POST', `${H(id)}/read`, alice.token);
    expect(await mine(alice.token, id)).toMatchObject({ pinned: true, read: true });
    expect((await call('POST', `${H(id)}/unread`, alice.token)).status).toBe(204);
    expect(await mine(alice.token, id)).toMatchObject({ pinned: true, read: false });
    // Pinning later does not unread it.
    await call('POST', `${H(id)}/read`, alice.token);
    await call('PUT', `${H(id)}/me`, alice.token, { archived: true });
    expect(await mine(alice.token, id)).toMatchObject({ archived: true, read: true });
  });

  it('counts unread handouts on the campaign list for a player, never for the DM', async () => {
    const unreadOf = async (token: string) =>
      (await call('GET', '/api/campaigns', token)).body.campaigns.find(
        (c: any) => c.campaign.id === campaign,
      ).unreadHandouts;
    const id = (await upload(dm.token)).body.handout.id;
    expect(await unreadOf(alice.token)).toBe(0); // a draft is not hers yet
    await showAll(id);
    expect(await unreadOf(alice.token)).toBe(1);
    expect(await unreadOf(bob.token)).toBe(1);
    await call('POST', `${H(id)}/read`, alice.token);
    expect(await unreadOf(alice.token)).toBe(0);
    expect(await unreadOf(bob.token)).toBe(1);
    expect(await unreadOf(dm.token)).toBeUndefined();
  });

  it('refuses the DM a read mark, and a handout the player may not see', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await showAll(id);
    expect((await call('POST', `${H(id)}/read`, dm.token)).status).toBe(403);
    expect((await call('POST', `${H(id)}/unread`, dm.token)).status).toBe(403);
    const draft = (await upload(dm.token)).body.handout.id;
    expect((await call('POST', `${H(draft)}/read`, alice.token)).status).toBe(404);
    expect((await call('POST', `${H(id)}/read`, outsider.token)).status).toBe(403);
  });

  it('lets someone it was shown to share it with the whole party, and nobody else', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await call('POST', `${H(id)}/show`, dm.token, { to: [bob.id] });
    expect((await call('POST', `${H(id)}/share-party`, alice.token, {})).status).toBe(404);
    expect((await call('GET', H(id), alice.token)).status).toBe(404);
    expect((await call('POST', `${H(id)}/share-party`, bob.token, {})).status).toBe(200);
    expect((await call('GET', H(id), alice.token)).status).toBe(200);
    expect(shown.at(-1)?.a).toEqual({ everyone: true, userIds: [] });
  });

  it('hiding takes it back to a draft and tells clients to drop it', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, { to: 'all' });
    await call('POST', `/api/campaigns/${campaign}/handouts/${id}/hide`, dm.token, {});
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}`, alice.token)).status,
    ).toBe(404);
    expect(removed).toEqual([{ c: campaign, id }]);
  });

  it('refuses to show a handout to someone who is not in the campaign', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    const r = await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, {
      to: [outsider.id],
    });
    expect(r.status).toBe(400);
  });

  it('text snippets work without file storage and are shown like any handout', async () => {
    const made = await call('POST', `/api/campaigns/${campaign}/handouts`, dm.token, {
      title: 'Riddle',
      text: 'Speak friend and enter.',
    });
    expect(made.status).toBe(201);
    const id = made.body.handout.id;
    expect(made.body.handout).toMatchObject({ kind: 'text', hasFile: false, visibility: 'dm' });
    await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, { to: 'all' });
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}`, alice.token)).body.handout
        .body,
    ).toBe('Speak friend and enter.');
  });
});

const PNG2 = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 9),
]);

describe('a set of pictures', () => {
  const addImage = (token: string, id: string, file = PNG2, c = campaign) =>
    call('POST', `/api/campaigns/${c}/handouts/${id}/images?name=b.png`, token, undefined, file);

  it('grows by one picture at a time, in order, and each one can be fetched', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    expect((await addImage(dm.token, id)).body.handout.fileCount).toBe(2);
    const list = (await call('GET', `/api/campaigns/${campaign}/handouts`, dm.token)).body.handouts;
    expect(list[0]).toMatchObject({ id, fileCount: 2, hasFile: true });
    const first = await call('GET', `/api/campaigns/${campaign}/handouts/${id}/files/0`, dm.token);
    const second = await call('GET', `/api/campaigns/${campaign}/handouts/${id}/files/1`, dm.token);
    expect(first.bytes.equals(PNG)).toBe(true);
    expect(second.bytes.equals(PNG2)).toBe(true);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}/file`, dm.token)).bytes.equals(
        PNG,
      ),
    ).toBe(true);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}/files/2`, dm.token)).status,
    ).toBe(404);
  });

  it('is limited to twelve pictures, and only the DM can add them', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    expect((await addImage(alice.token, id)).status).toBe(403);
    for (let i = 1; i < 12; i++) expect((await addImage(dm.token, id)).status).toBe(200);
    expect((await addImage(dm.token, id)).status).toBe(400);
  });

  it('never mixes: a PDF takes no pictures and a picture set takes no PDF', async () => {
    const pdf = (await upload(dm.token, campaign, 'title=Doc&kind=pdf&name=d.pdf', PDF)).body
      .handout.id;
    expect((await addImage(dm.token, pdf)).status).toBe(400);
    const set = (await upload(dm.token)).body.handout.id;
    expect((await addImage(dm.token, set, PDF)).status).toBe(415);
  });

  it('removes every file when the handout is deleted', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await addImage(dm.token, id);
    expect(media.files.size).toBe(2);
    await call('DELETE', `/api/campaigns/${campaign}/handouts/${id}`, dm.token);
    expect(media.files.size).toBe(0);
  });

  it('counts every picture against the campaign storage', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await addImage(dm.token, id);
    expect(await table.campaignHandoutBytes(campaign)).toBe(PNG.length + PNG2.length);
  });

  it('lets the DM remove a picture (never the last) and the rest close up in order', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await addImage(dm.token, id, PNG2);
    const path = (n: number) => `/api/campaigns/${campaign}/handouts/${id}/files/${n}`;
    expect((await call('DELETE', path(0), alice.token)).status).toBe(403);
    expect((await call('DELETE', path(0), dm.token)).body.handout.fileCount).toBe(1);
    expect((await call('GET', path(0), dm.token)).bytes.equals(PNG2)).toBe(true);
    expect(media.files.size).toBe(1); // the removed picture's bytes are gone too
    expect((await call('DELETE', path(0), dm.token)).status).toBe(400); // the last one stays
    expect((await call('DELETE', path(5), dm.token)).status).toBe(404);
  });

  it('lets the DM put the pictures in a new order, and refuses an order that is not a shuffle', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await addImage(dm.token, id, PNG2);
    const order = (body: unknown, token = dm.token) =>
      call('PUT', `/api/campaigns/${campaign}/handouts/${id}/files`, token, body);
    expect((await order({ order: [1, 0] })).body.handout.fileCount).toBe(2);
    const first = await call('GET', `/api/campaigns/${campaign}/handouts/${id}/files/0`, dm.token);
    expect(first.bytes.equals(PNG2)).toBe(true);
    expect((await order({ order: [0, 0] })).status).toBe(400);
    expect((await order({ order: [0] })).status).toBe(400);
    expect((await order({ order: [0, 2] })).status).toBe(400);
    expect((await order({ order: [0, 1] }, alice.token)).status).toBe(403);
  });

  it('lets the DM give a picture or PDF handout a caption, and clear it', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    const set = await call('PATCH', `/api/campaigns/${campaign}/handouts/${id}`, dm.token, {
      text: 'The ward on the north wall.',
    });
    expect(set.body.handout.body).toBe('The ward on the north wall.');
    const cleared = await call('PATCH', `/api/campaigns/${campaign}/handouts/${id}`, dm.token, {
      text: '',
    });
    expect(cleared.body.handout.body).toBeNull();
  });
});

describe('editing a handout', () => {
  it('tells clients to read a shown handout again, but says nothing about a draft', async () => {
    const id = (
      await call('POST', `/api/campaigns/${campaign}/handouts`, dm.token, {
        title: 'Riddle',
        text: 'Speak friend.',
      })
    ).body.handout.id;
    const path = `/api/campaigns/${campaign}/handouts/${id}`;
    await call('PATCH', path, dm.token, { text: 'A draft edit.' });
    expect(changed).toEqual([]);
    await call('POST', `${path}/show`, dm.token, { to: 'all' });
    await call('PATCH', path, dm.token, { text: 'A shown edit.' });
    await new Promise((r) => setTimeout(r, 50)); // the DM list is read before the frame is sent
    expect(changed).toEqual([{ c: campaign, id, v: 'all', dmIds: [dm.id] }]);
    await call('PATCH', path, alice.token, { text: 'nope' });
    expect(changed).toHaveLength(1);
  });

  it('lets the DM change the title and text, and players see the new version', async () => {
    const id = (
      await call('POST', `/api/campaigns/${campaign}/handouts`, dm.token, {
        title: 'Riddle',
        text: 'Speak friend.',
      })
    ).body.handout.id;
    await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, { to: 'all' });
    const edited = await call('PATCH', `/api/campaigns/${campaign}/handouts/${id}`, dm.token, {
      title: 'The riddle',
      text: 'Speak friend and enter.',
    });
    expect(edited.status).toBe(200);
    const seen = (await call('GET', `/api/campaigns/${campaign}/handouts/${id}`, alice.token)).body
      .handout;
    expect(seen).toMatchObject({ title: 'The riddle', body: 'Speak friend and enter.' });
    expect(seen.visibility).toBe('all');
  });

  it('refuses players, empty titles, and text on a picture', async () => {
    const text = (
      await call('POST', `/api/campaigns/${campaign}/handouts`, dm.token, {
        title: 'Riddle',
        text: 'Speak friend.',
      })
    ).body.handout.id;
    const patch = (id: string, token: string, body: object) =>
      call('PATCH', `/api/campaigns/${campaign}/handouts/${id}`, token, body);
    expect((await patch(text, alice.token, { title: 'x' })).status).toBe(403);
    expect((await patch(text, dm.token, { title: '   ' })).status).toBe(400);
    const picture = (await upload(dm.token)).body.handout.id;
    expect((await patch(picture, dm.token, { title: 'A better name' })).status).toBe(200);
  });
});

describe('who may do what', () => {
  it('only the DM creates, shows, hides and deletes', async () => {
    expect((await upload(alice.token)).status).toBe(403);
    expect(
      (
        await call('POST', `/api/campaigns/${campaign}/handouts`, alice.token, {
          title: 'x',
          text: 'y',
        })
      ).status,
    ).toBe(403);
    const id = (await upload(dm.token)).body.handout.id;
    await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, { to: 'all' });
    for (const action of ['show', 'hide']) {
      expect(
        (
          await call('POST', `/api/campaigns/${campaign}/handouts/${id}/${action}`, alice.token, {
            to: 'all',
          })
        ).status,
      ).toBe(403);
    }
    expect(
      (await call('DELETE', `/api/campaigns/${campaign}/handouts/${id}`, alice.token)).status,
    ).toBe(403);
  });

  it('is closed to non-members and to the unauthenticated', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    await call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, { to: 'all' });
    expect((await call('GET', `/api/campaigns/${campaign}/handouts`, outsider.token)).status).toBe(
      403,
    );
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/${id}/file`, outsider.token)).status,
    ).toBe(403);
    expect((await call('GET', `/api/campaigns/${campaign}/handouts`)).status).toBe(401);
  });

  it('a handout is reachable only through its own campaign', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    expect((await call('GET', `/api/campaigns/${other}/handouts/${id}`, dm.token)).status).toBe(
      404,
    );
    expect(
      (await call('GET', `/api/campaigns/${other}/handouts/${id}/file`, dm.token)).status,
    ).toBe(404);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts/not-a-uuid`, dm.token)).status,
    ).toBe(404);
  });
});

describe('uploads are checked by their bytes', () => {
  it('rejects HTML and SVG dressed up as images, and a PDF sent as an image', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    expect((await upload(dm.token, campaign, 'title=x&kind=image', html)).status).toBe(415);
    expect((await upload(dm.token, campaign, 'title=x&kind=image', svg)).status).toBe(415);
    expect((await upload(dm.token, campaign, 'title=x&kind=image', PDF)).status).toBe(415);
    expect((await upload(dm.token, campaign, 'title=x&kind=pdf', PNG)).status).toBe(415);
    expect(media.files.size).toBe(0);
  });

  it('accepts a PDF as a pdf, and requires a title and a valid kind', async () => {
    expect((await upload(dm.token, campaign, 'title=Lore&kind=pdf', PDF)).status).toBe(201);
    expect((await upload(dm.token, campaign, 'kind=pdf', PDF)).status).toBe(400);
    expect((await upload(dm.token, campaign, 'title=x&kind=exe', PDF)).status).toBe(400);
  });

  it('rejects an empty file and one over the size limit', async () => {
    expect((await upload(dm.token, campaign, 'title=x&kind=image', Buffer.alloc(0))).status).toBe(
      400,
    );
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_HANDOUT_BYTES)]);
    expect((await upload(dm.token, campaign, 'title=x&kind=image', big)).status).toBe(413);
  });

  it('refuses a player before reading the body, so an oversized upload is forbidden rather than too large', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_HANDOUT_BYTES)]);
    expect((await upload(alice.token, campaign, 'title=x&kind=image', big)).status).toBe(403);
    expect((await upload(outsider.token, campaign, 'title=x&kind=image', PNG)).status).toBe(403);
  });

  it('stops a campaign that has used up its file quota', async () => {
    const f = backend.newId();
    await table.putMedia({
      id: f,
      ownerId: dm.id,
      kind: 'image',
      mime: 'image/png',
      bytes: MAX_CAMPAIGN_HANDOUT_BYTES,
      sha256: 'x',
      originalName: 'big',
      createdAt: 1,
    });
    await table.putHandout({
      id: backend.newId(),
      campaignId: campaign,
      title: 'big',
      kind: 'image',
      body: null,
      mediaIds: [f],
      visibility: 'dm',
      recipients: [],
      createdBy: dm.id,
      createdAt: 1,
    });
    expect((await upload(dm.token)).status).toBe(413);
    expect((await upload(dm.token, other)).status).toBe(201); // another campaign is unaffected
  });
});

describe('deleting', () => {
  it('removes the handout, its metadata and the file bytes', async () => {
    const id = (await upload(dm.token)).body.handout.id;
    expect(media.files.size).toBe(1);
    expect(
      (await call('DELETE', `/api/campaigns/${campaign}/handouts/${id}`, dm.token)).status,
    ).toBe(204);
    expect(media.files.size).toBe(0);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/handouts`, dm.token)).body.handouts,
    ).toEqual([]);
    expect(removed).toEqual([{ c: campaign, id }]);
  });
});

describe('media helpers', () => {
  it('recognises the supported formats from their first bytes only', () => {
    expect(detectMedia(PNG)?.mime).toBe('image/png');
    expect(detectMedia(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(detectMedia(Buffer.from('GIF89a....'))?.mime).toBe('image/gif');
    expect(detectMedia(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))?.mime).toBe('image/webp');
    expect(detectMedia(PDF)?.mime).toBe('application/pdf');
    expect(detectMedia(Buffer.from('OggS\0'))?.kind).toBe('audio');
    expect(detectMedia(Buffer.from('#!/bin/sh\necho hi'))).toBeUndefined();
    expect(detectMedia(Buffer.alloc(0))).toBeUndefined();
  });

  it('disk storage refuses an id that could escape its directory', async () => {
    const disk = new DiskMediaStorage('/tmp/never-written');
    for (const id of ['../etc/passwd', 'a/b', '..', '']) {
      await expect(disk.put(id, Buffer.from('x'))).rejects.toThrow(/invalid media id/);
      await expect(disk.get(id)).rejects.toThrow(/invalid media id/);
    }
  });
});

describe('when a whole campaign is deleted', () => {
  // Rows go by the database's cascade; the in-memory stores are separate maps with no such link.
  it.runIf(backend.kind === 'postgres')(
    'leaves its handout files behind until the sweeper removes them, and keeps files still in use',
    async () => {
      expect((await upload(dm.token)).status).toBe(201);
      expect((await upload(dm.token, campaign, 'title=Two&kind=map&name=n.png')).status).toBe(201);
      expect(media.files.size).toBe(2);
      // Nothing is orphaned while the handouts exist.
      expect(await new HandoutMediaSweeper(table, media).sweep(0)).toBe(0);

      expect(await backend.store.deleteCampaign(campaign)).toBe(true);
      expect(media.files.size).toBe(2); // the rows went with the campaign; the bytes did not
      expect(await new HandoutMediaSweeper(table, media).sweep(0)).toBe(2);
      expect(media.files.size).toBe(0);
    },
  );
});

describe('previews of handout pictures', () => {
  const url = (id: string, index = 0) => `/api/campaigns/${campaign}/handouts/${id}/files/${index}`;
  const bigPicture = () =>
    sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#486' } })
      .png()
      .toBuffer();
  const share = (id: string) =>
    call('POST', `/api/campaigns/${campaign}/handouts/${id}/show`, dm.token, { to: 'all' });
  /** A picture handout as an old one is: saved before previews, so with no preview stored. */
  async function oldPicture(file?: Buffer) {
    const id = (
      await upload(
        dm.token,
        campaign,
        'title=Map&kind=map&name=m.png',
        file ?? (await bigPicture()),
      )
    ).body.handout.id as string;
    for (const key of [...media.files.keys()]) if (key.endsWith('-480')) media.files.delete(key);
    return id;
  }
  const mediaIdOf = async (id: string) => (await table.getHandout(id))!.mediaIds[0]!;

  it('gives a DM and a member a WebP no wider than 480 px, with the original headers', async () => {
    const id = await oldPicture();
    await share(id);
    for (const p of [dm, alice]) {
      const got = await call('GET', `${url(id)}/preview`, p.token);
      expect(got.status).toBe(200);
      expect(got.headers.get('content-type')).toBe('image/webp');
      expect(got.headers.get('x-content-type-options')).toBe('nosniff');
      expect(got.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect((await sharp(got.bytes).metadata()).width).toBe(480);
    }
  });

  it('is as private as the picture: not for a player before it is shown, nor for a stranger', async () => {
    const id = await oldPicture();
    const original = (await call('GET', url(id), alice.token)).status;
    expect(original).toBe(404);
    expect((await call('GET', `${url(id)}/preview`, alice.token)).status).toBe(original);
    await share(id);
    const strangers = (await call('GET', url(id), outsider.token)).status;
    expect((await call('GET', `${url(id)}/preview`, outsider.token)).status).toBe(strangers);
    expect(strangers).toBeGreaterThanOrEqual(400);
    expect((await call('GET', `${url(id)}/preview`, undefined)).status).toBe(401);
  });

  it('has no preview for a PDF', async () => {
    const id = (await upload(dm.token, campaign, 'title=Rules&kind=pdf&name=r.pdf', PDF)).body
      .handout.id as string;
    expect((await call('GET', `${url(id)}/preview`, dm.token)).status).toBe(404);
  });

  it('makes the preview of an old picture on the first request, keeps it, and serves it after', async () => {
    const id = await oldPicture();
    const key = previewId(await mediaIdOf(id));
    expect(media.files.has(key)).toBe(false);
    expect((await call('GET', `${url(id)}/preview`, dm.token)).status).toBe(200);
    expect(media.files.has(key)).toBe(true);
    // Whatever is stored is what is served: a later request does not make it again.
    media.files.set(key, Buffer.from('stored once'));
    expect((await call('GET', `${url(id)}/preview`, dm.token)).bytes.toString()).toBe(
      'stored once',
    );
  });

  it('serves the original, and does not keep trying, when the picture cannot be read', async () => {
    const id = await oldPicture(PNG);
    for (let i = 0; i < 2; i += 1) {
      const got = await call('GET', `${url(id)}/preview`, dm.token);
      expect(got.status).toBe(200);
      expect(got.bytes.equals(PNG)).toBe(true);
    }
    expect(media.files.has(previewId(await mediaIdOf(id)))).toBe(false);
  });

  it('leaves no preview behind when a picture is removed or the handout is deleted', async () => {
    const id = await oldPicture();
    await call(
      'POST',
      `/api/campaigns/${campaign}/handouts/${id}/images?name=b.png`,
      dm.token,
      undefined,
      await bigPicture(),
    );
    for (const i of [0, 1]) await call('GET', `${url(id, i)}/preview`, dm.token);
    expect([...media.files.keys()].filter((k) => k.endsWith('-480'))).toHaveLength(2);
    expect((await call('DELETE', url(id, 0), dm.token)).status).toBe(200);
    expect([...media.files.keys()].filter((k) => k.endsWith('-480'))).toHaveLength(1);
    expect(
      (await call('DELETE', `/api/campaigns/${campaign}/handouts/${id}`, dm.token)).status,
    ).toBe(204);
    expect(media.files.size).toBe(0);
  });
});

describe('saving a picture (0.9.4)', () => {
  const png = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#486' } })
      .png()
      .toBuffer();
  const previews = () => [...media.files.keys()].filter((k) => k.endsWith('-480'));
  const original = async (id: string, index = 0) =>
    (await call('GET', `/api/campaigns/${campaign}/handouts/${id}/files/${index}`, dm.token)).bytes;
  const save = async (file: Buffer) =>
    (await upload(dm.token, campaign, 'title=Map&kind=map&name=m.png', file)).body.handout
      .id as string;

  it('keeps a map within 4096 px exactly as uploaded, and makes its preview at once', async () => {
    const map = await png(3000, 2000);
    const id = await save(map);
    expect((await original(id)).equals(map)).toBe(true);
    expect(previews()).toHaveLength(1);
    const preview = media.files.get(previews()[0]!)!;
    expect((await sharp(preview).metadata()).width).toBe(480);
  });

  it('reduces a picture whose longest side is beyond 4096 px, and the record describes what was stored', async () => {
    const id = await save(await png(6000, 1000));
    const stored = await original(id);
    const meta = await sharp(stored).metadata();
    expect(meta.format).toBe('png');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(4096);
    const record = await table.getMedia((await table.getHandout(id))!.mediaIds[0]!);
    expect(record?.bytes).toBe(stored.length);
  });

  it('saves a picture that cannot be read as it is, with no preview, and does not fail', async () => {
    const id = await save(PNG);
    expect((await original(id)).equals(PNG)).toBe(true);
    expect(previews()).toHaveLength(0);
  });

  it('makes no preview of a PDF', async () => {
    await upload(dm.token, campaign, 'title=Rules&kind=pdf&name=r.pdf', PDF);
    expect(previews()).toHaveLength(0);
  });

  it('gives another picture added to a handout its preview too', async () => {
    const id = await save(await png(1000, 800));
    await call(
      'POST',
      `/api/campaigns/${campaign}/handouts/${id}/images?name=b.png`,
      dm.token,
      undefined,
      await png(900, 900),
    );
    expect(previews()).toHaveLength(2);
  });
});
