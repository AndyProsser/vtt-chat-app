import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import { MemoryPortraitStore, MemoryRecordsStore } from '@vtt-chat-app/ai';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { withHooks } from '../../../src/lib/http/summaryAddenda.js';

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

interface Person {
  id: string;
  token: string;
}

let server: Server;
let base: string;
let dm: Person;
let owner: Person;
let other: Person;
let portraits: MemoryPortraitStore;
let records: MemoryRecordsStore;
let path: string;
let characterId: string;

async function call(method: string, url: string, who: Person | undefined, body?: unknown) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(who ? { Authorization: `Bearer ${who.token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined, text };
}

async function person(name: string): Promise<Person> {
  const { body } = await call('POST', '/api/auth/register', undefined, {
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  return { id: body.user.id, token: body.sessionToken };
}

beforeEach(async () => {
  const store = await backend.reset();
  portraits = new MemoryPortraitStore();
  records = new MemoryRecordsStore();
  const app = createApp({ config: CONFIG, store, records, portraits });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dm = await person('dm');
  owner = await person('owner');
  other = await person('other');
  const campaign = (await call('POST', '/api/campaigns', dm, { name: 'Strahd' })).body.campaign.id;
  const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm, {})).body;
  for (const who of [owner, other]) await call('POST', '/api/campaigns/join', who, { code });
  characterId = (
    await call('POST', `/api/campaigns/${campaign}/characters`, owner, { name: 'Thrain' })
  ).body.character.id;
  path = `/api/campaigns/${campaign}/characters/${characterId}/portrait`;
  await portraits.putStory(characterId, { backstory: 'SECRET PAST' }, 'h');
  await portraits.markRead(characterId, 'h', ['owes a debt'], false);
  await portraits.replaceSheetLines(characterId, ['Sleeps lightly']);
  await portraits.addLine({ characterId, text: 'Seen once', source: 'play', at: 1 });
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const texts = (body: { lines: { text: string }[] }) => body.lines.map((l) => l.text);

describe('who sees a portrait', () => {
  it('lets the owner read and write the lines, and shows them no hooks or candidates', async () => {
    const read = await call('GET', path, owner);
    expect(texts(read.body)).toEqual(['Sleeps lightly']);
    expect(read.body.hooks).toBeUndefined();
    const added = await call('POST', `${path}/lines`, owner, { text: '  Hums\nat night ' });
    expect(texts(added.body)).toEqual(['Hums at night', 'Sleeps lightly']);
    const id = added.body.lines[1].id;
    const edited = await call('PATCH', `${path}/lines/${id}`, owner, { text: 'Never sleeps' });
    expect(edited.body.lines[1]).toMatchObject({ text: 'Never sleeps', edited: true });
    const removed = await call('DELETE', `${path}/lines/${id}`, owner);
    expect(texts(removed.body)).toEqual(['Hums at night']);
  });

  it('gives the DM the lines and the hooks', async () => {
    const read = await call('GET', path, dm);
    expect(texts(read.body)).toEqual(['Sleeps lightly']);
    expect(read.body.hooks).toEqual(['owes a debt']);
    expect((await call('POST', `${path}/lines`, dm, { text: 'Limps' })).status).toBe(200);
  });

  it('shows another player nothing', async () => {
    expect((await call('GET', path, other)).status).toBe(404);
    expect((await call('POST', `${path}/lines`, other, { text: 'x' })).status).toBe(404);
    expect((await call('GET', path, undefined)).status).toBe(401);
  });

  it('never returns story text', async () => {
    for (const who of [owner, dm])
      expect((await call('GET', path, who)).text).not.toContain('SECRET PAST');
  });

  it('keeps candidates and other characters’ lines out of reach', async () => {
    const hidden = (await portraits.lines(characterId)).find((l) => l.source === 'play')!;
    expect((await call('DELETE', `${path}/lines/${hidden.id}`, owner)).status).toBe(404);
    const elsewhere = await portraits.addLine({
      characterId: 'x',
      text: 'theirs',
      source: 'hand',
      at: 1,
    });
    expect((await call('PATCH', `${path}/lines/${elsewhere.id}`, dm, { text: 'y' })).status).toBe(
      404,
    );
  });

  it('refuses an empty, long or ninth hand-written line', async () => {
    expect((await call('POST', `${path}/lines`, owner, { text: ' ' })).status).toBe(400);
    expect((await call('POST', `${path}/lines`, owner, { text: 'x'.repeat(201) })).status).toBe(
      400,
    );
    for (let i = 0; i < 8; i += 1)
      expect((await call('POST', `${path}/lines`, owner, { text: `habit ${i}` })).status).toBe(200);
    expect((await call('POST', `${path}/lines`, owner, { text: 'one more' })).status).toBe(400);
  });
});

describe('whose portraits there are', () => {
  it('lists every character to the DM, and a player only their own', async () => {
    const campaignId = path.split('/')[3]!;
    for (const [id, userId] of [
      [characterId, owner.id],
      ['c-other', other.id],
    ] as const)
      portraits.characters.push({
        id,
        campaignId,
        userId,
        name: id,
        race: null,
        className: null,
      });
    const url = `/api/campaigns/${campaignId}/portraits`;
    const ids = async (who: Person) =>
      (await call('GET', url, who)).body.characters.map((c: { id: string }) => c.id);
    expect(await ids(dm)).toEqual([characterId, 'c-other']);
    expect(await ids(owner)).toEqual([characterId]);
    expect((await call('GET', url, undefined)).status).toBe(401);
  });
});

describe('accepting a line read from the sheet', () => {
  it('lets the owner or the DM accept it, and nobody else', async () => {
    const waiting = (await call('GET', path, owner)).body.lines[0];
    expect(waiting).toMatchObject({ text: 'Sleeps lightly', approved: false });
    const url = `${path}/lines/${waiting.id}/accept`;
    expect((await call('POST', url, other)).status).toBe(404);
    expect((await call('POST', url, undefined)).status).toBe(401);
    for (const who of [owner, dm]) {
      const accepted = await call('POST', url, who);
      expect(accepted.body.lines[0]).toMatchObject({ approved: true });
    }
  });

  it('counts a line a person typed as accepted', async () => {
    const added = await call('POST', `${path}/lines`, owner, { text: 'Limps' });
    expect(added.body.lines[0]).toMatchObject({ text: 'Limps', approved: true });
  });
});

describe('lines waiting to be accepted', () => {
  it('are mentioned on the DM’s brief until they are dealt with, and never to a player', async () => {
    const campaignId = path.split('/')[3]!;
    portraits.characters.push({
      id: characterId,
      campaignId,
      userId: owner.id,
      name: 'Thrain',
      race: null,
      className: null,
    });
    const id = '00000000-0000-4000-8000-000000000009';
    await records.putRecording({
      id,
      campaignId,
      startedAt: 1,
      stoppedAt: 2,
      status: 'processed',
    });
    for (const [kind, visibility] of [
      ['session', 'members'],
      ['dm-only', 'dm'],
    ] as const)
      await records.putSummary({
        recordingId: id,
        kind,
        subject: '',
        visibility,
        text: kind,
        modelCalls: 1,
        createdAt: 1,
      });
    const url = `/api/campaigns/${campaignId}/recordings/${id}`;
    const seen = async (who: Person) => (await call('GET', url, who)).text;
    expect(await seen(dm)).toContain('Waiting for you');
    expect(await seen(dm)).toContain('Thrain: 1 portrait line to accept or remove');
    expect(await seen(owner)).not.toContain('Waiting for you');
    const [line] = (await call('GET', path, dm)).body.lines;
    await call('POST', `${path}/lines/${line.id}/accept`, dm);
    expect(await seen(dm)).not.toContain('Waiting for you');
  });
});

describe('hooks on the DM’s brief', () => {
  const summaries = ['session', 'dm-only', 'notes'].map((kind) => ({
    recordingId: 'r',
    kind: kind as 'session' | 'dm-only' | 'notes',
    subject: '',
    visibility: 'dm' as const,
    text: kind,
    modelCalls: 1,
    createdAt: 1,
  }));

  it('go on the brief and nowhere else', () => {
    const out = withHooks(summaries, [{ name: 'Thrain', hooks: ['owes a debt'] }], 'Vex');
    expect(out.map((s) => s.text)).toEqual([
      'session',
      'dm-only\n\n## Character hooks\n- Thrain: owes a debt\n- Vex has little written on their sheet: a line or two from their player would help the bard.',
      'notes',
    ]);
    expect(withHooks(summaries, [])).toEqual(summaries);
  });
});
