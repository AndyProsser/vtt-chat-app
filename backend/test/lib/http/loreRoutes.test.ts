/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON bodies */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_CAMPAIGN_HANDOUT_BYTES } from '../../../src/consts/index.js';
import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import {
  MemoryLoreStore,
  PostgresLoreStore,
  type LoreStore,
} from '../../../src/lib/lore/loreStore.js';
import { MemoryMediaStorage } from '../../../src/lib/media/mediaStorage.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import { PostgresTableStore } from '../../../src/lib/table/postgresTableStore.js';
import type { TableStore } from '../../../src/lib/table/tableStore.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const config = (ai: boolean): BackendConfig => ({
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
  features: { ai, recording: ai, bridge: false, playerMap: false },
});

let server: Server;
let base: string;
let table: TableStore;
let lore: LoreStore;
let dm: { token: string };
let alice: { token: string };
let campaign: string;
let other: string;
let queued: string[];
let reads: string[];

async function call(method: string, path: string, token?: string, body?: unknown, raw?: Buffer) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(raw ? { 'Content-Type': 'application/octet-stream' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(raw
      ? { body: new Uint8Array(raw) }
      : body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (response.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text) : null,
  } as { status: number; body: any };
}

async function person(name: string) {
  const { body } = await call('POST', '/api/auth/register', undefined, {
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  return { token: body.sessionToken as string };
}

async function start(ai = true) {
  queued = [];
  reads = [];
  const store = await backend.reset();
  table =
    backend.kind === 'postgres' ? new PostgresTableStore(backend.pool!) : new MemoryTableStore();
  lore = backend.kind === 'postgres' ? new PostgresLoreStore(backend.pool!) : new MemoryLoreStore();
  const app = createApp({
    config: config(ai),
    store,
    table,
    lore,
    media: new MemoryMediaStorage(),
    loreEnqueue: async (campaignId: string, job: 'build' | 'read' | 'links') =>
      void (job === 'read' ? reads : queued).push(campaignId),
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dm = await person('dm');
  alice = await person('alice');
  campaign = (await call('POST', '/api/campaigns', dm.token, { name: 'A' })).body.campaign.id;
  other = (await call('POST', '/api/campaigns', dm.token, { name: 'B' })).body.campaign.id;
  const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
  await call('POST', '/api/campaigns/join', alice.token, { code });
}

afterEach(() => new Promise<void>((resolve) => void server.close(() => resolve())));

const root = (c = campaign) => `/api/campaigns/${c}/lore`;
const paste = (text = 'Greywick is cursed.', title?: string) =>
  call('POST', `${root()}/sources`, dm.token, { text, ...(title ? { title } : {}) });
const file = (name: string, bytes: Buffer | string) =>
  call('POST', `${root()}/sources?name=${name}`, dm.token, undefined, Buffer.from(bytes));

describe(`Lore Import sources (${backend.kind})`, () => {
  describe('on a server with AI', () => {
    beforeEach(() => start());

    it('starts empty', async () => {
      expect((await call('GET', root(), dm.token)).body).toEqual({
        sources: [],
        build: null,
        waiting: 0,
      });
    });

    it.each([
      ['GET', '', undefined],
      ['POST', '/sources', { text: 'hi' }],
      ['GET', '/sources/00000000-0000-4000-8000-000000000000', undefined],
      ['PATCH', '/sources/00000000-0000-4000-8000-000000000000', { text: 'hi' }],
      ['DELETE', '/sources/00000000-0000-4000-8000-000000000000', undefined],
    ])('refuses a player %s %s', async (method, path, body) => {
      expect((await call(method, `${root()}${path}`, alice.token, body)).status).toBe(403);
    });

    it('refuses a player before reading a body that is over the limit', async () => {
      const huge = { text: 'x'.repeat(2_000_000) };
      expect((await call('POST', `${root()}/sources`, alice.token, huge)).status).toBe(403);
    });

    it('keeps a paste, ready, and gives its text back', async () => {
      const made = await paste('Greywick is cursed.', 'Scribbles');
      expect(made.status).toBe(201);
      expect(made.body.source).toMatchObject({
        title: 'Scribbles',
        kind: 'paste',
        status: 'ready',
        built: false,
      });
      expect(
        (await call('GET', `${root()}/sources/${made.body.source.id}`, dm.token)).body.text,
      ).toBe('Greywick is cursed.');
    });

    it('takes a paste of the full 200,000 characters, and not one more', async () => {
      expect((await paste('x'.repeat(200_000))).status).toBe(201);
      expect((await paste('x'.repeat(200_001))).status).toBe(413);
    });

    it('refuses a paste with nothing in it', async () => {
      expect((await paste('   \n ')).status).toBe(400);
    });

    it('does not find another campaign’s source', async () => {
      const { id } = (await paste()).body.source;
      expect((await call('GET', `${root(other)}/sources/${id}`, dm.token)).status).toBe(404);
      expect((await call('DELETE', `${root(other)}/sources/${id}`, dm.token)).status).toBe(404);
    });

    it.each([
      ['scribbles.md', 'markdown', 'scribbles'],
      ['journal.txt', 'text', 'journal'],
    ])('reads %s', async (name, kind, title) => {
      const made = await file(name, 'The harbour freezes.');
      expect(made.status).toBe(201);
      expect(made.body.source).toMatchObject({ kind, title, status: 'ready' });
    });

    it('refuses the old .doc', async () => {
      expect((await file('old.doc', 'anything')).status).toBe(415);
    });

    it('refuses a .txt that is not text', async () => {
      expect((await file('a.txt', Buffer.from([0xff, 0xfe, 0xfd, 0xc0]))).status).toBe(415);
    });

    it('refuses a file that would take the campaign past its storage', async () => {
      const spy = vi
        .spyOn(table, 'campaignHandoutBytes')
        .mockResolvedValue(MAX_CAMPAIGN_HANDOUT_BYTES);
      expect((await file('a.txt', 'one more')).status).toBe(413);
      spy.mockRestore();
    });

    it('counts the text already kept against the campaign’s storage, for files and pastes alike', async () => {
      const spy = vi
        .spyOn(table, 'campaignHandoutBytes')
        .mockResolvedValue(MAX_CAMPAIGN_HANDOUT_BYTES - 100);
      expect((await paste('x'.repeat(80))).status).toBe(201);
      expect((await paste('x'.repeat(80))).status).toBe(413);
      expect((await file('a.txt', 'x'.repeat(80))).status).toBe(413);
      spy.mockRestore();
    });

    it('does not let an edit grow a source past the campaign’s storage', async () => {
      const { id } = (await paste('x'.repeat(80))).body.source;
      const spy = vi
        .spyOn(table, 'campaignHandoutBytes')
        .mockResolvedValue(MAX_CAMPAIGN_HANDOUT_BYTES - 100);
      const patch = (text: string) => call('PATCH', `${root()}/sources/${id}`, dm.token, { text });
      expect((await patch('y'.repeat(90))).status).toBe(200);
      expect((await patch('y'.repeat(150))).status).toBe(413);
      spy.mockRestore();
    });

    it('holds at most 500 sources in a campaign', async () => {
      const at = {
        kind: 'paste',
        status: 'ready',
        text: 'x',
        mediaId: null,
        contentHash: 'h',
        builtHash: null,
        createdAt: 1,
        updatedAt: 1,
      } as const;
      for (let i = 0; i < 500; i++)
        await lore.putSource({
          ...at,
          id: crypto.randomUUID(),
          campaignId: campaign,
          title: `s${i}`,
        });
      expect((await paste()).status).toBe(413);
    });

    it('lets only one of several pastes at once into the last of the room', async () => {
      const spy = vi.spyOn(table, 'campaignHandoutBytes').mockImplementation(async () => {
        // Slow enough that every request is past its check before the first one writes, unless they take turns.
        await new Promise((resolve) => setTimeout(resolve, 150));
        return MAX_CAMPAIGN_HANDOUT_BYTES - 100;
      });
      const statuses = await Promise.all(
        Array.from({ length: 6 }, () => paste('x'.repeat(80)).then((r) => r.status)),
      );
      expect(statuses.sort()).toEqual([201, 413, 413, 413, 413, 413]);
      spy.mockRestore();
    });

    it('new text makes a built source unbuilt, and a new title alone does not', async () => {
      const { id } = (await paste()).body.source;
      const stored = (await lore.getSource(id))!;
      await lore.putSource({ ...stored, builtHash: stored.contentHash });

      const renamed = await call('PATCH', `${root()}/sources/${id}`, dm.token, {
        title: 'Harbour',
      });
      expect(renamed.body.source).toMatchObject({ title: 'Harbour', built: true });
      const edited = await call('PATCH', `${root()}/sources/${id}`, dm.token, {
        text: 'It thawed.',
      });
      expect(edited.body.source).toMatchObject({ title: 'Harbour', built: false });
    });

    it('deletes a source', async () => {
      const { id } = (await paste()).body.source;
      expect((await call('DELETE', `${root()}/sources/${id}`, dm.token)).status).toBe(204);
      expect((await call('GET', root(), dm.token)).body.sources).toEqual([]);
    });
  });

  describe('files the worker reads', () => {
    beforeEach(() => start());
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

    it.each([
      ['Lore.docx', zip, 'docx'],
      ['Gazetteer.pdf', Buffer.from('%PDF-1.4 hello'), 'pdf'],
      ['harbour-map.png', png, 'image'],
    ])('takes %s as a source to be read, and queues the reading', async (name, bytes, kind) => {
      const res = await file(name, bytes);
      expect(res.status).toBe(201);
      expect(res.body.source).toMatchObject({ kind, status: 'reading', built: false });
      expect(reads).toEqual([campaign]);
    });

    it.each([
      ['Lore.docx', Buffer.from('not a zip')],
      ['Gazetteer.pdf', Buffer.from('not a pdf')],
      ['map.png', Buffer.from('<svg></svg>')],
      ['old.doc', zip],
    ])('refuses %s when it is not what it says', async (name, bytes) => {
      expect((await file(name, bytes)).status).toBe(415);
      expect(reads).toEqual([]);
    });

    it('counts the file against the campaign’s storage', async () => {
      const spy = vi
        .spyOn(table, 'campaignHandoutBytes')
        .mockResolvedValue(MAX_CAMPAIGN_HANDOUT_BYTES - 4);
      expect((await file('Lore.docx', zip)).status).toBe(413);
      spy.mockRestore();
    });

    it('takes the stored file with it when the source is deleted', async () => {
      const { id } = (await file('Lore.docx', zip)).body.source;
      const mediaId = (await lore.getSource(id))!.mediaId!;
      expect(await table.getMedia(mediaId)).toBeDefined();
      expect((await call('DELETE', `${root()}/sources/${id}`, dm.token)).status).toBe(204);
      expect(await table.getMedia(mediaId)).toBeUndefined();
    });
  });

  describe('narrations', () => {
    beforeEach(() => start());
    const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.alloc(16)]);
    const m4a = Buffer.concat([Buffer.from('\0\0\0\x20ftypM4A '), Buffer.alloc(16)]);
    const add = async (name = 'session-zero.wav') =>
      (await file(name, wav)).body.source.id as string;
    const settle = async (id: string, status: 'ready' | 'no-text' | 'failed') => {
      const r = (await lore.getSource(id))!;
      await lore.putSource({ ...r, status, text: status === 'ready' ? 'words' : null });
      return r.mediaId!;
    };
    const look = () => call('GET', root(), dm.token);

    it.each([
      ['memo.m4a', m4a],
      ['memo.wav', wav],
      ['memo.mp3', Buffer.from('ID3\x04 hello')],
      ['memo.ogg', Buffer.from('OggS hello')],
    ])('takes %s as a narration to transcribe', async (name, bytes) => {
      const res = await file(name, bytes);
      expect(res.status).toBe(201);
      expect(res.body.source).toMatchObject({ kind: 'audio', status: 'reading' });
    });

    it.each([
      ['note.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
      ['note.mp4', Buffer.from('\0\0\0\x20ftypiso5\0\0\0\0', 'latin1')],
      ['android.m4a', Buffer.from('\0\0\0\x20ftypmp42\0\0\0\0', 'latin1')],
    ])('takes a phone’s %s', async (name, bytes) => {
      const res = await file(name, bytes);
      expect(res.status).toBe(201);
      expect(res.body.source).toMatchObject({ kind: 'audio', status: 'reading' });
    });

    it('refuses a picture format that happens to be MP4-shaped', async () => {
      expect((await file('x.mp4', Buffer.from('\0\0\0\x20ftypheic', 'latin1'))).status).toBe(415);
    });

    it('refuses an eleventh while ten still hold their audio', async () => {
      for (let i = 0; i < 9; i++) await add();
      const second = await add();
      expect((await file('three.wav', wav)).status).toBe(409);
      await settle(second, 'ready');
      await look();
      expect((await file('three.wav', wav)).status).toBe(201);
    });

    it.each(['ready', 'no-text'] as const)('deletes the audio once it is %s', async (status) => {
      const id = await add();
      const mediaId = await settle(id, status);
      await look();
      expect(await table.getMedia(mediaId)).toBeUndefined();
      expect((await lore.getSource(id))!.mediaId).toBeNull();
    });

    it('keeps the audio of one that failed, and reads it again when asked', async () => {
      const id = await add();
      const mediaId = await settle(id, 'failed');
      await look();
      expect(await table.getMedia(mediaId)).toBeDefined();
      reads.length = 0;
      const res = await call('POST', `${root()}/sources/${id}/read`, dm.token);
      expect(res.status).toBe(202);
      expect(res.body.source.status).toBe('reading');
      expect(reads).toEqual([campaign]);
    });

    it('will not read again what has not failed, or for a player', async () => {
      const id = await add();
      expect((await call('POST', `${root()}/sources/${id}/read`, dm.token)).status).toBe(409);
      expect((await call('POST', `${root()}/sources/${id}/read`, alice.token)).status).toBe(403);
    });

    it('deletes the audio of a narration deleted while it is being transcribed', async () => {
      const id = await add();
      const mediaId = (await lore.getSource(id))!.mediaId!;
      await call('DELETE', `${root()}/sources/${id}`, dm.token);
      expect(await table.getMedia(mediaId)).toBeUndefined();
    });
  });

  describe('building and reviewing', () => {
    beforeEach(() => start());
    const build = () => call('POST', `${root()}/build`, dm.token);

    it('queues a build of a new source, and refuses a second while it waits', async () => {
      await paste();
      const first = await build();
      expect(first.status).toBe(202);
      expect(first.body.build).toMatchObject({ status: 'queued', done: 0, total: 0 });
      expect(queued).toEqual([campaign]);
      expect((await build()).status).toBe(409);
    });

    it('refuses a build with nothing to read', async () => {
      expect((await build()).status).toBe(409);
      expect(queued).toEqual([]);
    });

    it('takes a deleted source’s suggestions with it, and keeps those another source still backs', async () => {
      const gone = (await paste('a', 'Old draft')).body.source.id as string;
      const kept = (await paste('b', 'Town')).body.source.id as string;
      const card = (sourceIds: string[], fingerprint: string) => ({
        id: crypto.randomUUID(),
        campaignId: campaign,
        body: { kind: 'loot' as const, name: fingerprint, description: '', quantity: 1 },
        sourceIds,
        fingerprint,
        state: 'waiting' as const,
        createdAt: 1,
      });
      await lore.insertItems([card([gone], 'only'), card([gone, kept], 'both')]);
      expect((await call('DELETE', `${root()}/sources/${gone}`, dm.token)).status).toBe(204);
      expect((await lore.listItems(campaign, 'waiting')).map((i) => i.fingerprint)).toEqual([
        'both',
      ]);
      expect((await call('GET', root(), dm.token)).body.waiting).toBe(1);
    });

    describe('saving notes that may have changed underneath', () => {
      const notes = () => `/api/campaigns/${campaign}/gm/notes`;
      const save = (body: string, base: number | null, token = dm.token) =>
        call('POST', `${notes()}/save`, token, { body, base });

      it('saves over the page it started from, including no page at all', async () => {
        const first = await save('one', null);
        expect(first.status).toBe(200);
        expect((await save('two', first.body.updatedAt)).status).toBe(200);
        expect((await call('GET', notes(), dm.token)).body.body).toBe('two');
      });

      it('refuses when the page has changed since, and leaves it alone', async () => {
        const first = await save('one', null);
        await call('PUT', notes(), dm.token, { body: 'accepted on the phone' });
        expect((await save('mine', first.body.updatedAt)).status).toBe(409);
        expect((await save('mine', null)).status).toBe(409);
        expect((await call('GET', notes(), dm.token)).body.body).toBe('accepted on the phone');
      });

      it('is the DM’s alone', async () => {
        expect((await save('x', null, alice.token)).status).toBe(403);
      });
    });

    it('serves the waiting suggestions and takes an answer', async () => {
      const { id: sourceId } = (await paste('x', 'Scribbles')).body.source;
      const id = crypto.randomUUID();
      await lore.insertItems([
        {
          id,
          campaignId: campaign,
          body: { kind: 'notes', section: 'Premise', before: '', after: 'A curse.', excerpts: [] },
          sourceIds: [sourceId],
          fingerprint: 'f',
          state: 'waiting',
          createdAt: 1,
        },
      ]);
      expect((await call('GET', `${root()}/review`, dm.token)).body.items).toEqual([
        expect.objectContaining({ id, kind: 'notes', outOfDate: false }),
      ]);
      expect(
        (await call('POST', `${root()}/review/${id}`, dm.token, { answer: 'accept' })).status,
      ).toBe(204);
      expect((await call('GET', `/api/campaigns/${campaign}/gm/notes`, dm.token)).body.body).toBe(
        '## Premise\nA curse.',
      );
      expect(
        (await call('POST', `${root()}/review/${id}`, dm.token, { answer: 'skip' })).status,
      ).toBe(409);
    });

    it.each([
      ['POST', '/build', undefined],
      ['GET', '/review', undefined],
      ['POST', '/review/00000000-0000-4000-8000-000000000000', { answer: 'skip' }],
    ])('refuses a player %s %s', async (method, path, body) => {
      expect((await call(method, `${root()}${path}`, alice.token, body)).status).toBe(403);
    });
  });

  describe('finding links', () => {
    beforeEach(() => start());

    it('starts a run for the DM, shows it, refuses a second, and no player', async () => {
      const url = `/api/campaigns/${campaign}/lore/links`;
      expect((await call('GET', url, dm.token)).body).toEqual({ run: null });
      expect((await call('POST', url, alice.token)).status).toBe(403);
      const started = await call('POST', url, dm.token);
      expect(started.status).toBe(202);
      expect(started.body).toEqual({ run: { status: 'queued', done: 0, total: 0, added: 0 } });
      expect((await call('GET', url, dm.token)).body).toEqual(started.body);
      expect((await call('POST', url, dm.token)).status).toBe(409);
      expect(queued).toEqual([campaign]);
    });
  });

  describe('the archive', () => {
    beforeEach(() => start());
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

    async function archive(id: string) {
      const record = (await lore.getSource(id))!;
      await lore.putSource({ ...record, builtHash: record.contentHash, archivedAt: Date.now() });
    }

    it('lists archived sources apart from the Transmute screen, with when they will go', async () => {
      const id = (await paste('Greywick is cursed.', 'Notes')).body.source.id;
      await archive(id);
      expect((await call('GET', root(), dm.token)).body.sources).toEqual([]);
      const { status, body } = await call('GET', `${root()}/archive`, dm.token);
      expect(status).toBe(200);
      expect(body.sources).toMatchObject([{ id, title: 'Notes', kind: 'paste' }]);
      expect(body.sources[0].deletesAt - body.sources[0].archivedAt).toBe(30 * 86_400_000);
    });

    it('restores a source, and still lets the DM read and delete an archived one', async () => {
      const id = (await paste()).body.source.id;
      await archive(id);
      expect((await call('GET', `${root()}/sources/${id}`, dm.token)).status).toBe(200);
      expect((await call('POST', `${root()}/sources/${id}/restore`, dm.token)).status).toBe(200);
      expect((await call('GET', root(), dm.token)).body.sources).toHaveLength(1);
      await archive(id);
      expect((await call('DELETE', `${root()}/sources/${id}`, dm.token)).status).toBe(204);
      expect((await call('GET', `${root()}/archive`, dm.token)).body.sources).toEqual([]);
    });

    it('lists builds, and deleting one takes its sources back to the Transmute screen', async () => {
      const id = (await paste('Greywick is cursed.', 'Notes')).body.source.id;
      await archive(id);
      const build = crypto.randomUUID();
      await lore.putBuild(campaign, { id: build, status: 'done', done: 1, total: 1 }, 5, [id]);
      const listed = await call('GET', `${root()}/archive`, dm.token);
      expect(listed.body.sources).toEqual([]);
      expect(listed.body.builds).toMatchObject([
        { id: build, waiting: 0, sources: [{ id, title: 'Notes' }] },
      ]);
      expect((await call('DELETE', `${root()}/builds/${build}`, dm.token)).status).toBe(204);
      expect((await call('GET', root(), dm.token)).body.sources).toHaveLength(1);
      expect((await call('DELETE', `${root()}/builds/${build}`, dm.token)).status).toBe(404);
    });

    it('moves an archived picture to the DM’s Notes', async () => {
      const id = (await file('map.png', png)).body.source.id;
      await archive(id);
      const moved = await call('POST', `${root()}/sources/${id}/to-notes`, dm.token);
      expect(moved.status).toBe(201);
      expect(moved.body.file).toMatchObject({ name: 'map', kind: 'image' });
      expect((await call('GET', `${root()}/archive`, dm.token)).body.sources).toEqual([]);
      const notes = await call('GET', `/api/campaigns/${campaign}/gm/notes`, dm.token);
      expect(notes.body.files).toHaveLength(1);
    });

    it('refuses a player every archive route, and another campaign’s source', async () => {
      const id = (await paste()).body.source.id;
      for (const [method, path] of [
        ['GET', '/archive'],
        ['POST', `/sources/${id}/restore`],
        ['POST', `/sources/${id}/to-notes`],
      ] as const)
        expect((await call(method, `${root()}${path}`, alice.token)).status).toBe(403);
      expect((await call('POST', `${root(other)}/sources/${id}/restore`, dm.token)).status).toBe(
        404,
      );
    });
  });

  describe('on a server without AI', () => {
    beforeEach(() => start(false));

    it('has no Lore Import at all', async () => {
      expect((await call('GET', root(), dm.token)).status).toBe(404);
    });
  });
});
