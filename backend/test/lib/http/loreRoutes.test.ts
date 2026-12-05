import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import express from 'express';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { errorHandler } from '../../../src/lib/http/middleware.js';
import { loreRoutes } from '../../../src/lib/http/loreRoutes.js';
import { MemoryLoreStore } from '../../../src/lib/lore/loreStore.js';
import { LoreService } from '../../../src/lib/lore/loreService.js';
import { MemoryMediaStorage } from '../../../src/lib/media/mediaStorage.js';
import type { RecallLive } from '../../../src/lib/recall/liveIndex.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';

// Row 5 (0.8.0): the lore import routes and storage. The extraction pipeline is 0.8.2: imports stay queued here.
const backend = await openTestBackend();
afterAll(() => backend.close());

const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200, 1)]);

let server: Server;
let base: string;
let tokens: Record<'dm' | 'pat', string>;
let lore: MemoryLoreStore;
let table: MemoryTableStore;
let campaignId: string;
let states: { campaignId: string; importId: string; status: string }[];
let lorePassages: { campaignId: string; importId: string; text: string }[];

beforeEach(async () => {
  states = [];
  lorePassages = [];
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  tokens = {} as typeof tokens;
  const users = {} as Record<'dm' | 'pat', Awaited<ReturnType<AccountService['register']>>>;
  for (const name of ['dm', 'pat'] as const) {
    users[name] = await accounts.register({
      email: `${name}@example.com`,
      displayName: name,
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    tokens[name] = (
      await accounts.signInWithPassword(`${name}@example.com`, 'correct horse battery')
    ).sessionToken;
  }
  campaignId = (await campaigns.createCampaign(users.dm, 'Saltmarrow')).id;
  const { code } = await campaigns.createInvite(users.dm, campaignId);
  await campaigns.joinWithInvite(users.pat, code);
  lore = new MemoryLoreStore();
  table = new MemoryTableStore();
  const live: Pick<RecallLive, 'lore'> = {
    lore: async (cId, importId, text) =>
      void lorePassages.push({ campaignId: cId, importId, text }),
  };
  const service = new LoreService({
    store,
    lore,
    table,
    media: new MemoryMediaStorage(),
    maxAudioBytes: 10_000,
    liveIndex: live,
    onState: (cId, importId, status) => states.push({ campaignId: cId, importId, status }),
  });
  const app = express();
  app.use(express.json());
  app.use(
    '/api/campaigns/:campaignId/lore',
    loreRoutes({ accounts, lore: service, maxAudioBytes: 10_000 }),
  );
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/campaigns/${campaignId}/lore`;
});
afterEach(() => new Promise<void>((r) => server.close(() => r())));

const call = async (
  method: string,
  path: string,
  who: 'dm' | 'pat',
  body?: unknown,
  raw?: Buffer,
) => {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens[who]}`,
      'content-type': raw ? 'audio/ogg' : 'application/json',
    },
    ...(raw ? { body: raw } : body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: res.status === 204 ? undefined : await res.json() };
};

const readyImport = async () => {
  const { body } = await call('POST', '', 'dm', {
    text: 'Mother Tidewarden runs the temple.',
    title: 'Backstory',
  });
  await lore.setProposals(body.importId, [
    {
      tempId: 'p1',
      kind: 'person',
      name: 'Mother Tidewarden',
      aliases: [],
      gist: 'runs the temple',
      relations: [],
      action: 'new',
      mergeIntoId: null,
      excerpt: 'Mother Tidewarden runs the temple.',
    },
    {
      tempId: 'p2',
      kind: 'place',
      name: 'Brackenford',
      aliases: [],
      gist: 'a temple town',
      relations: [{ otherName: 'Mother Tidewarden', fact: 'her temple is here' }],
      action: 'new',
      mergeIntoId: null,
      excerpt: '…',
    },
    {
      tempId: 'p3',
      kind: 'other',
      name: 'A Rumour',
      aliases: [],
      gist: 'not kept',
      relations: [],
      action: 'new',
      mergeIntoId: null,
      excerpt: '…',
    },
  ]);
  return body.importId as string;
};

describe('lore import (row 5)', () => {
  it('takes text, queues it, and lists it', async () => {
    const created = await call('POST', '', 'dm', { text: 'Long ago…', title: 'The story so far' });
    expect(created.status).toBe(201);
    const list = await call('GET', '', 'dm');
    expect(list.body.imports).toEqual([
      expect.objectContaining({
        id: created.body.importId,
        title: 'The story so far',
        kind: 'text',
        status: 'queued',
        appliedAt: null,
      }),
    ]);
  });

  it('takes an audio narration as its bytes', async () => {
    const created = await call('POST', '?title=Narration', 'dm', undefined, OGG);
    expect(created.status).toBe(201);
    expect((await call('GET', '', 'dm')).body.imports[0]).toMatchObject({
      kind: 'audio',
      title: 'Narration',
    });
  });

  it('holds at most two narrations waiting to be transcribed per campaign (security review)', async () => {
    expect((await call('POST', '?title=One', 'dm', undefined, OGG)).status).toBe(201);
    expect((await call('POST', '?title=Two', 'dm', undefined, OGG)).status).toBe(201);
    const third = await call('POST', '?title=Three', 'dm', undefined, OGG);
    expect(third.status).toBe(409);
    expect(third.body.message).toMatch(/wait/i);
    // Text is not held back: it takes no disk.
    expect((await call('POST', '', 'dm', { text: 'More lore.' })).status).toBe(201);
  });

  it('cannot be raced past the cap by sending narrations at once (security review)', async () => {
    const results = await Promise.all(
      ['A', 'B', 'C', 'D'].map((t) => call('POST', `?title=${t}`, 'dm', undefined, OGG)),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
  });

  it('counts a narration until its audio is gone: applying one frees its slot and deletes the audio', async () => {
    const first = await call('POST', '?title=One', 'dm', undefined, OGG);
    await call('POST', '?title=Two', 'dm', undefined, OGG);
    await lore.setProposals(first.body.importId, []); // transcribed and read by the 0.8.2 pipeline
    expect(
      (await call('POST', `/${first.body.importId}/apply`, 'dm', { keep: [], tableKnows: [] }))
        .status,
    ).toBe(204);
    expect((await lore.get(first.body.importId))?.mediaId).toBeNull();
    expect((await call('POST', '?title=Three', 'dm', undefined, OGG)).status).toBe(201);
  });

  it('still counts a failed narration that holds its audio', async () => {
    const one = await call('POST', '?title=One', 'dm', undefined, OGG);
    await call('POST', '?title=Two', 'dm', undefined, OGG);
    const failed = await lore.get(one.body.importId);
    await lore.put({ ...failed!, status: 'failed' });
    expect((await call('POST', '?title=Three', 'dm', undefined, OGG)).status).toBe(409);
  });

  it('refuses proposals before they are ready', async () => {
    const created = await call('POST', '', 'dm', { text: 'Long ago…' });
    expect((await call('GET', `/${created.body.importId}/proposals`, 'dm')).status).toBe(409);
  });

  it('applies only what the DM keeps: DM-only unless the table may know, with relations and lore passages', async () => {
    const id = await readyImport();
    expect((await call('GET', `/${id}/proposals`, 'dm')).body.proposals).toHaveLength(3);
    const applied = await call('POST', `/${id}/apply`, 'dm', {
      keep: ['p1', 'p2'],
      tableKnows: ['p2'],
    });
    expect(applied.status).toBe(204);
    const terms = await table.listGlossary(campaignId);
    expect(terms.map((t) => [t.term, t.source, t.visibility, t.dmOwned])).toEqual([
      ['Brackenford', 'import-text', 'table', true],
      ['Mother Tidewarden', 'import-text', 'dm', true],
    ]);
    expect(await table.listGlossaryRelations(campaignId)).toEqual([
      expect.objectContaining({ fact: 'her temple is here' }),
    ]);
    expect(lorePassages).toEqual([
      { campaignId, importId: id, text: 'Mother Tidewarden runs the temple.' },
    ]);
    expect(states.at(-1)).toEqual({ campaignId, importId: id, status: 'applied' });
    expect((await call('POST', `/${id}/apply`, 'dm', { keep: [], tableKnows: [] })).status).toBe(
      409,
    );
  });

  it('deletes an import not yet applied, and refuses to delete one that was', async () => {
    const queued = await call('POST', '', 'dm', { text: 'Long ago…' });
    expect((await call('DELETE', `/${queued.body.importId}`, 'dm')).status).toBe(204);
    expect((await call('GET', '', 'dm')).body.imports).toEqual([]);
    const id = await readyImport();
    await call('POST', `/${id}/apply`, 'dm', { keep: [], tableKnows: [] });
    expect((await call('DELETE', `/${id}`, 'dm')).status).toBe(409);
  });

  it('is the DM’s alone', async () => {
    expect((await call('GET', '', 'pat')).status).toBe(403);
    expect((await call('POST', '', 'pat', { text: 'x' })).status).toBe(403);
  });
});
