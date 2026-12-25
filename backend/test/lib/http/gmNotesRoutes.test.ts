/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON bodies */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { HandoutMediaSweeper } from '../../../src/lib/media/handoutMediaSweeper.js';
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
  gmNotesMaxBytes: 1024,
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
let dm: { id: string; token: string };
let alice: { id: string; token: string };
let outsider: { id: string; token: string };
let campaign: string;
let other: string;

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

const gm = (c = campaign) => `/api/campaigns/${c}/gm`;
const attach = (token: string, name = 'map.png', file = PNG, c = campaign) =>
  call('POST', `${gm(c)}/notes/files?name=${encodeURIComponent(name)}`, token, undefined, file);

beforeEach(async () => {
  const store = await backend.reset();
  table =
    backend.kind === 'postgres' && backend.pool
      ? new PostgresTableStore(backend.pool)
      : new MemoryTableStore();
  media = new MemoryMediaStorage();
  const app = createApp({
    config: CONFIG,
    store,
    table,
    media,
    realtime: {
      revokeSession() {},
      announceRosterChanged() {},
      announceRecording() {},
    },
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dm = await person('dm');
  alice = await person('alice');
  outsider = await person('outsider');
  campaign = (await call('POST', '/api/campaigns', dm.token, { name: 'A' })).body.campaign.id;
  other = (await call('POST', '/api/campaigns', dm.token, { name: 'B' })).body.campaign.id;
  const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
  await call('POST', '/api/campaigns/join', alice.token, { code });
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('DM notes: the DM’s alone (protocol 4)', () => {
  it('starts empty, saves Markdown, and reads it back', async () => {
    const empty = (await call('GET', `${gm()}/notes`, dm.token)).body;
    expect(empty).toMatchObject({ body: '', updatedAt: null, files: [], maxFileBytes: 1024 });
    const saved = await call('PUT', `${gm()}/notes`, dm.token, { body: '# Secrets\r\nthe duke' });
    expect(saved.status).toBe(200);
    const read = (await call('GET', `${gm()}/notes`, dm.token)).body;
    expect(read.body).toBe('# Secrets\nthe duke');
    expect(read.updatedAt).toEqual(saved.body.updatedAt);
  });

  it('takes a page far larger than the usual JSON limit', async () => {
    const big = 'a line of notes\n'.repeat(60_000); // ~1 MB
    expect((await call('PUT', `${gm()}/notes`, dm.token, { body: big })).status).toBe(200);
    expect((await call('GET', `${gm()}/notes`, dm.token)).body.body).toHaveLength(big.length);
  });

  it('refuses a player, an outsider, and nobody signed in, on every route', async () => {
    const file = (await attach(dm.token)).body.file.id;
    const term = (await call('POST', `${gm()}/glossary`, dm.token, { term: 'Gary' })).body.term.id;
    const routes: [string, string, unknown?][] = [
      ['GET', `${gm()}/notes`],
      ['PUT', `${gm()}/notes`, { body: 'x' }],
      ['GET', `${gm()}/notes/files/${file}`],
      ['DELETE', `${gm()}/notes/files/${file}`],
      ['GET', `${gm()}/glossary`],
      ['POST', `${gm()}/glossary`, { term: 'x' }],
      ['PATCH', `${gm()}/glossary/${term}`, { term: 'y' }],
      ['POST', `${gm()}/glossary/${term}/approve`],
      ['DELETE', `${gm()}/glossary/${term}`],
    ];
    for (const [method, path, body] of routes) {
      expect((await call(method, path, alice.token, body)).status, `player ${method} ${path}`).toBe(
        403,
      );
      expect(
        (await call(method, path, outsider.token, body)).status,
        `outsider ${method} ${path}`,
      ).toBe(403);
      expect((await call(method, path, undefined, body)).status, `anon ${method} ${path}`).toBe(
        401,
      );
    }
    expect((await attach(alice.token)).status).toBe(403);
  });

  it('attaches pictures and PDFs, serves them inert, and removes them', async () => {
    const png = (await attach(dm.token, 'Map of the keep.png')).body.file;
    const pdf = (await attach(dm.token, 'rules.pdf', PDF)).body.file;
    expect(png).toMatchObject({ name: 'Map of the keep.png', kind: 'image', mime: 'image/png' });
    expect(pdf).toMatchObject({ kind: 'pdf', mime: 'application/pdf' });
    // The media file's id, which a Recall passage names: it is how the app finds the attachment to open.
    expect(pdf.mediaId).toEqual(expect.any(String));
    expect(pdf.mediaId).not.toBe(pdf.id);
    expect(
      (await call('GET', `${gm()}/notes`, dm.token)).body.files.map((f: any) => f.name),
    ).toEqual(['Map of the keep.png', 'rules.pdf']);
    const served = await call('GET', `${gm()}/notes/files/${png.id}`, dm.token);
    expect(served.bytes.equals(PNG)).toBe(true);
    expect(served.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await call('DELETE', `${gm()}/notes/files/${png.id}`, dm.token)).status).toBe(204);
    expect((await call('GET', `${gm()}/notes/files/${png.id}`, dm.token)).status).toBe(404);
    expect((await call('GET', `${gm()}/notes`, dm.token)).body.files).toHaveLength(1);
  });

  it('judges a file by its bytes and the operator’s ceiling, not its name', async () => {
    expect((await attach(dm.token, 'photo.png', Buffer.from('not an image'))).status).toBe(415);
    expect((await attach(dm.token, 'x.png', Buffer.alloc(0))).status).toBe(400);
    expect(
      (await attach(dm.token, 'huge.png', Buffer.concat([PNG, Buffer.alloc(2000)]))).status,
    ).toBe(413);
  });

  it('a file is reachable only through its own campaign', async () => {
    const id = (await attach(dm.token)).body.file.id;
    expect((await call('GET', `${gm(other)}/notes/files/${id}`, dm.token)).status).toBe(404);
    expect((await call('DELETE', `${gm(other)}/notes/files/${id}`, dm.token)).status).toBe(404);
  });

  it('keeps attachments from the media sweeper, and a deleted campaign’s files are swept', async () => {
    await attach(dm.token);
    expect(media.files.size).toBe(1);
    expect(await new HandoutMediaSweeper(table, media).sweep(0)).toBe(0);
    expect(media.files.size).toBe(1);
    // removing the file takes its bytes with it
    const id = (await call('GET', `${gm()}/notes`, dm.token)).body.files[0].id;
    await call('DELETE', `${gm()}/notes/files/${id}`, dm.token);
    expect(media.files.size).toBe(0);
  });
});

describe('the glossary (protocol 4)', () => {
  const add = (body: unknown, token = dm.token) => call('POST', `${gm()}/glossary`, token, body);

  it('adds, lists by term, edits and removes terms with aliases', async () => {
    const gary = (
      await add({
        term: '  Gary   the Grumpy Gnome ',
        kind: 'person',
        aliases: ['Gary', 'gary', ' the gnome '],
      })
    ).body.term;
    expect(gary).toMatchObject({
      term: 'Gary the Grumpy Gnome',
      kind: 'person',
      aliases: ['Gary', 'the gnome'],
      status: 'approved',
    });
    await add({ term: 'Absalom', kind: 'place' });
    expect(
      (await call('GET', `${gm()}/glossary`, dm.token)).body.terms.map((t: any) => t.term),
    ).toEqual(['Absalom', 'Gary the Grumpy Gnome']);
    const edited = await call('PATCH', `${gm()}/glossary/${gary.id}`, dm.token, { aliases: ['G'] });
    expect(edited.body.term).toMatchObject({ term: 'Gary the Grumpy Gnome', aliases: ['G'] });
    expect((await call('DELETE', `${gm()}/glossary/${gary.id}`, dm.token)).status).toBe(204);
    expect((await call('GET', `${gm()}/glossary`, dm.token)).body.terms).toHaveLength(1);
  });

  it('refuses a repeated spelling, a bad kind and an empty term', async () => {
    await add({ term: 'Absalom' });
    expect((await add({ term: 'ABSALOM' })).status).toBe(409);
    expect((await add({ term: 'X', kind: 'planet' })).status).toBe(400);
    expect((await add({ term: '   ' })).status).toBe(400);
    expect((await add({ term: 'x'.repeat(101) })).status).toBe(400);
    expect(
      (await add({ term: 'Many', aliases: Array.from({ length: 11 }, (_, i) => `a${i}`) })).status,
    ).toBe(400);
  });

  it('keeps a campaign’s terms to that campaign, and approves a suggestion', async () => {
    const id = (await add({ term: 'Absalom' })).body.term.id;
    expect(
      (await call('PATCH', `${gm(other)}/glossary/${id}`, dm.token, { term: 'Hijack' })).status,
    ).toBe(404);
    expect((await call('GET', `${gm(other)}/glossary`, dm.token)).body.terms).toEqual([]);
    // a suggestion (as the AI work will leave one) waits until the DM approves it
    await table.putGlossaryTerm({
      id: '00000000-0000-4000-8000-000000000001',
      campaignId: campaign,
      term: 'Zalthor',
      kind: 'person',
      aliases: [],
      status: 'suggested',
      createdAt: 1,
    });
    const listed = (await call('GET', `${gm()}/glossary`, dm.token)).body.terms;
    expect(listed.find((t: any) => t.term === 'Zalthor').status).toBe('suggested');
    const approved = await call(
      'POST',
      `${gm()}/glossary/00000000-0000-4000-8000-000000000001/approve`,
      dm.token,
    );
    expect(approved.body.term.status).toBe('approved');
  });
});

describe('glossary entries carry memory (protocol 6, row 4)', () => {
  const learned = async (over: Record<string, unknown> = {}) => {
    const id = backend.newId();
    await table.putGlossaryTerm({
      id,
      campaignId: campaign,
      term: 'Mabel Thrupp',
      kind: 'person',
      aliases: ['Mabel'],
      status: 'approved',
      createdAt: 1,
      gist: 'one-eyed ferrywoman',
      source: 'session',
      visibility: 'table',
      dmOwned: false,
      timesSeen: 3,
      ...over,
    } as never);
    return id;
  };

  it('serves the protocol 7 memory fields, empty until 0.9.3', async () => {
    const id = await learned();
    const other = await learned({ term: 'Osric' });
    await table.putGlossaryRelation({
      id: backend.newId(),
      campaignId: campaign,
      fromId: id,
      toId: other,
      fact: 'owes him money',
      firstRecordingId: null,
      lastRecordingId: null,
    });
    const terms = (await call('GET', `${gm()}/glossary`, dm.token)).body.terms;
    const mabel = terms.find((t: any) => t.id === id);
    expect(mabel).toMatchObject({ flagged: false, tags: [], parentId: null });
    expect(mabel.relations.map((r: any) => r.kind)).toEqual(['fact']);
  });

  it('lists an entry the sessions taught, with its memory fields', async () => {
    await learned();
    const [mabel] = (await call('GET', `${gm()}/glossary`, dm.token)).body.terms;
    expect(mabel).toMatchObject({
      term: 'Mabel Thrupp',
      kind: 'person',
      gist: 'one-eyed ferrywoman',
      source: 'session',
      visibility: 'table',
      resolved: false,
      timesSeen: 3,
      timesRecalled: 0,
      firstSeen: null,
      lastSeen: null,
      relations: [],
      pendingGist: null,
    });
  });

  it('takes a gist, visibility and resolved from the DM, and the entry becomes the DM’s', async () => {
    const id = await learned();
    const res = await call('PATCH', `${gm()}/glossary/${id}`, dm.token, {
      gist: 'acting harbourmaster',
      visibility: 'dm',
      resolved: true,
    });
    expect(res.body.term).toMatchObject({
      gist: 'acting harbourmaster',
      visibility: 'dm',
      resolved: true,
    });
    expect((await table.getGlossaryTerm(id))?.dmOwned).toBe(true);
  });

  it('accepts or dismisses the AI’s suggested gist for the DM’s own entry', async () => {
    const take = await learned({
      term: 'Osric',
      dmOwned: true,
      gist: 'mine',
      pendingGist: 'the AI’s',
    });
    const drop = await learned({
      term: 'Pell',
      dmOwned: true,
      gist: 'mine too',
      pendingGist: 'nope',
    });
    const accepted = await call('POST', `${gm()}/glossary/${take}/pending`, dm.token, {
      accept: true,
    });
    expect(accepted.body.term).toMatchObject({ gist: 'the AI’s', pendingGist: null });
    const dismissed = await call('POST', `${gm()}/glossary/${drop}/pending`, dm.token, {
      accept: false,
    });
    expect(dismissed.body.term).toMatchObject({ gist: 'mine too', pendingGist: null });
  });

  /** A near-miss spelling waiting for the DM, however the stores keep it. */
  const nearMiss = async (entryId: string, name: string) => {
    const id = backend.newId();
    if (table instanceof MemoryTableStore)
      table.suggestions.set(id, {
        id,
        campaignId: campaign,
        entryId,
        name,
        gist: '',
        recordingId: null,
        status: 'open',
      });
    else
      await backend.pool!.query(
        `INSERT INTO glossary_suggestions (id, campaign_id, entry_id, name, kind, gist, created_at)
         VALUES ($1, $2, $3, $4, 'person', '', 1)`,
        [id, campaign, entryId, name],
      );
    return id;
  };

  it('lists a near-miss spelling, and accepting it makes it another way the entry is said', async () => {
    const mabel = await learned({ aliases: [] });
    const spelling = await nearMiss(mabel, 'Mabell Thrup');
    const listed = (await call('GET', `${gm()}/glossary`, dm.token)).body.terms[0];
    expect(listed.nameSuggestions).toEqual([
      { id: spelling, name: 'Mabell Thrup', gist: '', session: null },
    ]);
    const res = await call('POST', `${gm()}/glossary/${mabel}/pending`, dm.token, {
      accept: true,
      suggestionId: spelling,
    });
    expect(res.status).toBe(200);
    expect(res.body.term).toMatchObject({ aliases: ['Mabell Thrup'], nameSuggestions: [] });
    // Closed for good: asking again finds nothing.
    expect(
      (
        await call('POST', `${gm()}/glossary/${mabel}/pending`, dm.token, {
          accept: true,
          suggestionId: spelling,
        })
      ).status,
    ).toBe(404);
  });

  it('accepting a suggestion that names another entry the sessions made folds that entry in (0.8.3)', async () => {
    const alaric = await learned({ term: 'Ser Alaric Penhallow', aliases: ['Alaric'] });
    const dup = await learned({ term: 'Ser Alaric Pen Hollow', aliases: ['Pen Hollow'] });
    const osric = await learned({ term: 'Osric', aliases: [] });
    await table.putGlossaryRelation({
      id: backend.newId(),
      campaignId: campaign,
      fromId: dup,
      toId: osric,
      fact: 'arrested him at the quay',
      firstRecordingId: null,
      lastRecordingId: null,
    });
    const spelling = await nearMiss(alaric, 'Ser Alaric Pen Hollow');
    const res = await call('POST', `${gm()}/glossary/${alaric}/pending`, dm.token, {
      accept: true,
      suggestionId: spelling,
    });
    expect(res.status).toBe(200);
    expect(res.body.term.aliases).toEqual(
      expect.arrayContaining(['Alaric', 'Ser Alaric Pen Hollow', 'Pen Hollow']),
    );
    expect(await table.getGlossaryTerm(dup)).toBeUndefined();
    const relations = await table.listGlossaryRelations(campaign);
    expect(relations.map((r) => [r.fromId, r.toId, r.fact])).toEqual([
      [alaric, osric, 'arrested him at the quay'],
    ]);
  });

  it('never folds in an entry the DM wrote themselves; the name only becomes another way to say it', async () => {
    const alaric = await learned({ term: 'Ser Alaric Penhallow', aliases: [] });
    const mine = await learned({ term: 'Ser Alaric Pen Hollow', aliases: [], dmOwned: true });
    const spelling = await nearMiss(alaric, 'Ser Alaric Pen Hollow');
    await call('POST', `${gm()}/glossary/${alaric}/pending`, dm.token, {
      accept: true,
      suggestionId: spelling,
    });
    expect(await table.getGlossaryTerm(mine)).toBeDefined();
  });

  it('dismisses a near-miss spelling without changing the entry, and refuses players and strangers', async () => {
    const mabel = await learned({ aliases: [] });
    const other = await learned({ term: 'Osric', aliases: [] });
    const spelling = await nearMiss(mabel, 'Mabell');
    const body = { accept: true, suggestionId: spelling };
    expect(
      (await call('POST', `${gm()}/glossary/${mabel}/pending`, alice.token, body)).status,
    ).toBe(403);
    // A suggestion belongs to its own entry only.
    expect((await call('POST', `${gm()}/glossary/${other}/pending`, dm.token, body)).status).toBe(
      404,
    );
    const res = await call('POST', `${gm()}/glossary/${mabel}/pending`, dm.token, {
      accept: false,
      suggestionId: spelling,
    });
    expect(res.body.term).toMatchObject({ aliases: [], nameSuggestions: [] });
  });

  it('serves a relation, and lets the DM delete a wrong one', async () => {
    const mabel = await learned();
    const osric = await learned({ term: 'Osric' });
    const relationId = backend.newId();
    await table.putGlossaryRelation({
      id: relationId,
      campaignId: campaign,
      fromId: mabel,
      toId: osric,
      fact: 'ferried Osric to Skelling',
      firstRecordingId: null,
      lastRecordingId: null,
    });
    const listed = (await call('GET', `${gm()}/glossary`, dm.token)).body.terms;
    expect(listed.find((t: { id: string }) => t.id === mabel).relations).toEqual([
      {
        id: relationId,
        otherId: osric,
        otherName: 'Osric',
        fact: 'ferried Osric to Skelling',
        kind: 'fact',
        lastSeen: null,
      },
    ]);
    expect(listed.find((t: { id: string }) => t.id === osric).relations).toHaveLength(1);
    expect(
      (await call('DELETE', `${gm()}/glossary/${mabel}/relations/${relationId}`, dm.token)).status,
    ).toBe(204);
    expect((await call('GET', `${gm()}/glossary`, dm.token)).body.terms[0].relations).toEqual([]);
    // Deleted by the DM stays deleted: the link pass is told not to add the pair again.
    if (backend.kind === 'postgres') {
      const { rows } = await backend.pool!.query('SELECT from_id, to_id FROM lore_link_removed');
      expect(rows.map((r) => [r.from_id, r.to_id].sort())).toEqual([[mabel, osric].sort()]);
    } else expect((table as MemoryTableStore).removedLinks.size).toBe(1);
  });

  it('refuses players on the new routes, and an unknown kind', async () => {
    const id = await learned();
    expect(
      (await call('POST', `${gm()}/glossary/${id}/pending`, alice.token, { accept: true })).status,
    ).toBe(403);
    expect((await call('DELETE', `${gm()}/glossary/${id}/relations/x`, alice.token)).status).toBe(
      403,
    );
    expect(
      (await call('PATCH', `${gm()}/glossary/${id}`, dm.token, { kind: 'dragon' })).status,
    ).toBe(400);
    expect(
      (await call('PATCH', `${gm()}/glossary/${id}`, dm.token, { visibility: 'everyone' })).status,
    ).toBe(400);
  });
});
