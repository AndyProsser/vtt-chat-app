import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import {
  MemoryJobQueue,
  MemoryPassageStore,
  MemoryRecordsStore,
  PostgresRecordsStore,
  DELETE_RECORDING_JOB,
  type RecordsStore,
} from '@vtt-chat-app/ai';
import { DEFAULT_AI_SETTINGS, DM_DELETE_MAX_MINUTES } from '@vtt-chat-app/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import { withState } from '../../../src/lib/http/summaryAddenda.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { MemoryRecallStore } from '../../../src/lib/recall/recallStore.js';
import { CampaignSearch } from '../../../src/lib/search/campaignSearch.js';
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
let records: RecordsStore;
let jobs: MemoryJobQueue;
let reported: [string, string, string][];

interface Person {
  id: string;
  token: string;
}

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

async function person(name: string): Promise<Person> {
  const { body } = await call('POST', '/api/auth/register', undefined, {
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  return { id: body.user.id, token: body.sessionToken };
}

let dm: Person;
let player: Person;
let outsider: Person;
let campaign: string;
let otherCampaign: string;
let devMode = false;

beforeEach(async () => {
  const store = await backend.reset();
  records =
    backend.kind === 'postgres' && backend.pool
      ? new PostgresRecordsStore(backend.pool)
      : new MemoryRecordsStore();
  jobs = new MemoryJobQueue();
  reported = [];
  const app = createApp({
    config: CONFIG,
    store,
    records,
    jobs,
    devMode,
    onVoiceEffect: (c, a, v) => reported.push([c, a, v]),
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  dm = await person('dm'); // the first account is the Admin
  player = await person('player');
  outsider = await person('outsider');
  campaign = (await call('POST', '/api/campaigns', dm.token, { name: 'Strahd' })).body.campaign.id;
  otherCampaign = (await call('POST', '/api/campaigns', dm.token, { name: 'Other' })).body.campaign
    .id;
  const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
  await call('POST', '/api/campaigns/join', player.token, { code });
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** A processed recording with two speakers, a whisper that must never surface, and both summaries. */
async function seed(campaignId = campaign, startedAt = 1_000, lastedMs = 10) {
  const id = backend.newId();
  await records.putRecording({
    id,
    campaignId,
    startedAt,
    stoppedAt: startedAt + lastedMs,
    status: 'processed',
  });
  await records.addRecordingEvent({ recordingId: id, at: startedAt, event: 'started' });
  await records.addRecordingEvent({ recordingId: id, at: startedAt + 10, event: 'stopped' });
  const track = (speaker: string, name: string, offset: number, isPrivate = false) => ({
    id: backend.newId(),
    recordingId: id,
    speakerId: speaker,
    speakerName: name,
    filePath: `/a/${speaker}.ogg`,
    startOffsetMs: offset,
    private: isPrivate,
    transcribedAt: null,
  });
  const alice = track('a', 'Aria', 0);
  const bob = track('b', 'Bruno', 2_000);
  const whisper = track('c', 'Carol', 0, true);
  for (const t of [alice, bob, whisper]) await records.putTrack(t);
  await records.saveTrackTranscript(
    alice.id,
    [{ startMs: 0, endMs: 1_500, text: 'I open the iron door' }],
    5,
  );
  await records.saveTrackTranscript(
    bob.id,
    [{ startMs: 500, endMs: 2_000, text: 'The dragon wakes' }],
    5,
  );
  const summary = (kind: 'session' | 'dm-only', visibility: 'members' | 'dm', text: string) =>
    records.putSummary({
      recordingId: id,
      kind,
      subject: '',
      visibility,
      text,
      modelCalls: 1,
      createdAt: 9,
    });
  await summary('session', 'members', 'The party opened a door and woke a dragon.');
  await summary('dm-only', 'dm', 'Secret: the dragon is actually the baron in disguise.');
  return id;
}

describe('access control', () => {
  it('needs a sign-in', async () => {
    const id = await seed();
    for (const path of ['', '/search?q=dragon', `/${id}`, `/${id}/transcript`]) {
      expect((await call('GET', `/api/campaigns/${campaign}/recordings${path}`)).status).toBe(401);
    }
  });

  it('is closed to someone who is not in the campaign', async () => {
    const id = await seed();
    for (const path of ['', '/search?q=dragon', `/${id}`, `/${id}/transcript`]) {
      const r = await call('GET', `/api/campaigns/${campaign}/recordings${path}`, outsider.token);
      expect(r.status, path).toBe(403);
    }
    expect(
      (await call('DELETE', `/api/campaigns/${campaign}/recordings/${id}`, outsider.token)).status,
    ).toBe(403);
  });

  it('does not reveal a recording through a different campaign’s URL', async () => {
    const id = await seed(otherCampaign);
    const asDmOfBoth = await call('GET', `/api/campaigns/${campaign}/recordings/${id}`, dm.token);
    expect(asDmOfBoth.status).toBe(404);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/recordings/${id}/transcript`, dm.token))
        .status,
    ).toBe(404);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/recordings/not-a-uuid`, dm.token)).status,
    ).toBe(404);
  });
});

describe('the title in the list', () => {
  it('shows the title the storyteller gave the tale, and null before there is one', async () => {
    const titled = await seed(campaign, 5_000);
    await records.putSummary({
      recordingId: titled,
      kind: 'session',
      subject: '',
      visibility: 'members',
      text: '# The Weeping Anchor\n\nThey arrived at dusk.',
      modelCalls: 1,
      createdAt: 10,
    });
    const untitled = await seed(campaign, 1_000);
    const list = await call('GET', `/api/campaigns/${campaign}/recordings`, player.token);
    const byId = (id: string) => list.body.recordings.find((r: { id: string }) => r.id === id);
    expect(byId(titled).title).toBe('The Weeping Anchor');
    expect(byId(untitled).title).toBeNull();
  });
});

describe('read and unread sessions', () => {
  const R = (id: string, tail: string) => `/api/campaigns/${campaign}/recordings/${id}${tail}`;
  const readOf = async (token: string, id: string) =>
    (
      (await call('GET', `/api/campaigns/${campaign}/recordings`, token)).body.recordings as {
        id: string;
        read: boolean;
      }[]
    ).find((r) => r.id === id)?.read;

  it('starts unread, and marking changes only the person who marked it', async () => {
    const id = await seed();
    expect(await readOf(player.token, id)).toBe(false);
    expect((await call('POST', R(id, '/read'), player.token)).status).toBe(204);
    expect(await readOf(player.token, id)).toBe(true);
    expect(await readOf(dm.token, id)).toBe(false);
    expect((await call('POST', R(id, '/read'), player.token)).status).toBe(204); // idempotent
    expect((await call('POST', R(id, '/unread'), player.token)).status).toBe(204);
    expect(await readOf(player.token, id)).toBe(false);
  });

  it('is for members of the recording’s own campaign only', async () => {
    const id = await seed();
    expect((await call('POST', R(id, '/read'), outsider.token)).status).toBe(403);
    const elsewhere = await seed(otherCampaign);
    expect((await call('POST', R(elsewhere, '/read'), player.token)).status).toBe(404);
  });
});

describe('search hits name their session', () => {
  it('carry the session’s title, start and the tab to open on', async () => {
    const id = await seed(campaign, 4_000);
    await records.putSummary({
      recordingId: id,
      kind: 'session',
      subject: '',
      visibility: 'members',
      text: '# The Weeping Anchor\n\nThe party opened a door and woke a dragon.',
      modelCalls: 1,
      createdAt: 10,
    });
    const asPlayer = await call(
      'GET',
      `/api/campaigns/${campaign}/recordings/search?q=dragon`,
      player.token,
    );
    expect(asPlayer.body.hits[0]).toMatchObject({
      recordingId: id,
      title: 'The Weeping Anchor',
      startedAt: 4_000,
      tab: 'tale',
    });
    const asDm = await call(
      'GET',
      `/api/campaigns/${campaign}/recordings/search?q=dragon`,
      dm.token,
    );
    const spoken = asDm.body.hits.find((h: { source: string }) => h.source === 'transcript');
    expect(spoken.tab).toBe('transcript');
  });
});

describe('reading history', () => {
  it('lists a campaign’s recordings, newest first, with only the summaries you may read', async () => {
    const older = await seed(campaign, 1_000);
    const newer = await seed(campaign, 5_000);
    await seed(otherCampaign, 9_000);

    const asPlayer = await call('GET', `/api/campaigns/${campaign}/recordings`, player.token);
    expect(asPlayer.body.recordings.map((r: { id: string }) => r.id)).toEqual([newer, older]);
    expect(asPlayer.body.recordings[0].summaries).toEqual(['session']);

    const asDm = await call('GET', `/api/campaigns/${campaign}/recordings`, dm.token);
    expect(asDm.body.recordings[0].summaries.sort()).toEqual(['dm-only', 'session']);
  });

  it('tells the DM, and only the DM, whether the raw audio is still kept', async () => {
    const id = await seed();
    const dmView = () =>
      call('GET', `/api/campaigns/${campaign}/recordings`, dm.token).then(
        (r) => r.body.recordings[0],
      );
    expect((await dmView()).audio).toBe('kept');
    for (const t of await records.listTracks(id)) await records.markTrackPurged(t.id, 7);
    expect((await dmView()).audio).toBe('purged');
    const asPlayer = await call('GET', `/api/campaigns/${campaign}/recordings`, player.token);
    expect(asPlayer.body.recordings[0].audio).toBeUndefined();
  });

  it('DM-only summaries are returned to the DM alone', async () => {
    const id = await seed();
    const asPlayer = (
      await call('GET', `/api/campaigns/${campaign}/recordings/${id}`, player.token)
    ).body;
    expect(asPlayer.summaries.map((s: { kind: string }) => s.kind)).toEqual(['session']);
    expect(JSON.stringify(asPlayer)).not.toContain('baron');

    const asDm = (await call('GET', `/api/campaigns/${campaign}/recordings/${id}`, dm.token)).body;
    expect(asDm.summaries.map((s: { kind: string }) => s.kind).sort()).toEqual([
      'dm-only',
      'session',
    ]);
    expect(asDm.events.map((e: { event: string }) => e.event)).toEqual(['started', 'stopped']);
  });

  it('keeps the transcript and the scribe’s notes from a player', async () => {
    const id = await seed();
    await records.putSummary({
      recordingId: id,
      kind: 'notes',
      subject: '',
      visibility: 'dm',
      text: '- Aria opened the iron door.',
      modelCalls: 1,
      createdAt: 1, // written first, shown last
    });
    const url = `/api/campaigns/${campaign}/recordings/${id}`;
    expect((await call('GET', `${url}/transcript`, player.token)).status).toBe(403);
    const asPlayer = await call('GET', url, player.token);
    expect(asPlayer.body.summaries.map((x: { kind: string }) => x.kind)).toEqual(['session']);
    expect(JSON.stringify(asPlayer.body)).not.toContain('iron door');
    const asDm = await call('GET', url, dm.token);
    expect(asDm.body.summaries.map((x: { kind: string }) => x.kind)).toEqual([
      'session',
      'dm-only',
      'notes',
    ]);
  });

  it('serves the merged transcript with speakers, and never a private track', async () => {
    const id = await seed();
    const { body } = await call(
      'GET',
      `/api/campaigns/${campaign}/recordings/${id}/transcript`,
      dm.token,
    );
    expect(
      body.utterances.map((u: { speaker: { name: string }; text: string }) => [
        u.speaker.name,
        u.text,
      ]),
    ).toEqual([
      ['Aria', 'I open the iron door'],
      ['Bruno', 'The dragon wakes'],
    ]);
    expect(body.utterances[1].startMs).toBe(2_500); // Bruno's track began 2 s in, his line 0.5 s after that
    expect(JSON.stringify(body)).not.toContain('Carol');
  });

  it('puts typed chat on the transcript timeline, marked typed, never a whisper or an ooc line', async () => {
    const id = await seed();
    const chat = (at: number, detail: Record<string, unknown>) =>
      records.addRecordingEvent({ recordingId: id, at: 1_000 + at, event: 'chat', detail });
    await chat(1_000, { senderId: 'a', senderName: 'Aria', text: 'I nock an arrow', kind: 'chat' });
    await chat(1_100, { senderId: 'c', senderName: 'Carol', text: 'psst zircon', to: 'a' });
    await chat(1_200, { senderId: 'a', senderName: 'Aria', text: 'pizza is here', kind: 'ooc' });
    const { body } = await call(
      'GET',
      `/api/campaigns/${campaign}/recordings/${id}/transcript`,
      dm.token,
    );
    expect(
      body.utterances.map((u: { speaker: { name: string }; text: string; typed?: boolean }) => [
        u.speaker.name,
        u.text,
        u.typed ?? false,
      ]),
    ).toEqual([
      ['Aria', 'I open the iron door', false],
      ['Aria', 'I nock an arrow', true],
      ['Bruno', 'The dragon wakes', false],
    ]);
    expect(JSON.stringify(body)).not.toMatch(/zircon|pizza/);
  });
});

describe('scenes', () => {
  /** A recording where the DM started "Drowned Crypt" two minutes in and 70 s of speech followed. */
  async function seedScene() {
    const id = await seed();
    const start = 1_000;
    await records.addRecordingEvent({
      recordingId: id,
      at: start + 120_000,
      event: 'scene',
      detail: { action: 'start', sceneId: 'sc1', name: 'Drowned Crypt', ambience: ['Dripping'] },
    });
    await records.addRecordingEvent({
      recordingId: id,
      at: start + 130_000,
      event: 'voice',
      detail: { voice: 'dragon', by: 'Dana' },
    });
    const t = {
      id: backend.newId(),
      recordingId: id,
      speakerId: 'a',
      speakerName: 'Aria',
      filePath: '/a/late.ogg',
      startOffsetMs: 0,
      private: false,
      transcribedAt: null,
    };
    await records.putTrack(t);
    await records.saveTrackTranscript(
      t.id,
      [
        { startMs: 20_000, endMs: 100_000, text: 'before the crypt' },
        { startMs: 121_000, endMs: 191_000, text: 'we descend' },
      ],
      5,
    );
    await records.putSummary({
      recordingId: id,
      kind: 'chapter',
      subject: '2',
      visibility: 'members',
      text: 'They went down.',
      modelCalls: 1,
      createdAt: 9,
    });
    return id;
  }

  it('shows the scene as a marker next to the transcript, not as a spoken line', async () => {
    const id = await seedScene();
    const { body } = await call(
      'GET',
      `/api/campaigns/${campaign}/recordings/${id}/transcript`,
      dm.token,
    );
    expect(body.markers).toEqual([{ atMs: 120_000, kind: 'scene', text: 'Drowned Crypt' }]);
    expect(JSON.stringify(body.utterances)).not.toContain('Drowned');
    expect(JSON.stringify(body)).not.toContain('dragon"'); // voice cues are not transcript lines
  });

  it('gives a recording its chapters, and the chapter summary its scene name', async () => {
    const id = await seedScene();
    const { body } = await call('GET', `/api/campaigns/${campaign}/recordings/${id}`, player.token);
    expect(body.chapters).toEqual([
      { number: 1, startMs: 0 },
      { number: 2, startMs: 120_000, title: 'Drowned Crypt' },
    ]);
    expect(body.summaries.find((x: { kind: string }) => x.kind === 'chapter')).toMatchObject({
      subject: '2',
      title: 'Drowned Crypt',
    });
  });

  it('has no markers or chapters for a recording without scenes', async () => {
    const id = await seed();
    const t = await call('GET', `/api/campaigns/${campaign}/recordings/${id}/transcript`, dm.token);
    expect(t.body.markers).toBeUndefined();
    const d = await call('GET', `/api/campaigns/${campaign}/recordings/${id}`, dm.token);
    expect(d.body.chapters).toBeUndefined();
  });
});

describe('voice effect report', () => {
  it('is the DM’s alone and validates the name', async () => {
    const url = `/api/campaigns/${campaign}/recordings/voice-effect`;
    expect((await call('POST', url, player.token, { voice: 'giant' })).status).toBe(403);
    expect((await call('POST', url, outsider.token, { voice: 'giant' })).status).toBe(403);
    expect((await call('POST', url, dm.token, { voice: 'Giant!!' })).status).toBe(400);
    expect(reported).toEqual([]);
    expect((await call('POST', url, dm.token, { voice: 'giant' })).status).toBe(204);
    expect(reported).toEqual([[campaign, dm.id, 'giant']]);
  });
});

describe('search', () => {
  const search = (token: string, q: string, c = campaign) =>
    call('GET', `/api/campaigns/${c}/recordings/search?q=${encodeURIComponent(q)}`, token);

  it('finds a spoken line with who said it and when, for the DM', async () => {
    const id = await seed();
    const { status, body } = await search(dm.token, 'dragon');
    expect(status).toBe(200);
    const hit = body.hits.find(
      (h: { source: string; speakerName?: string }) => h.source === 'transcript',
    );
    expect(hit).toMatchObject({ recordingId: id, speakerName: 'Bruno', atMs: 2_500 });
    expect(hit.snippet.toLowerCase()).toContain('dragon');
  });

  it('finds a typed chat line, marked as chat with who typed it and when, and never a whisper', async () => {
    const id = await seed();
    await records.addRecordingEvent({
      recordingId: id,
      at: 1_000 + 4_000,
      event: 'chat',
      detail: { senderId: 'a', senderName: 'Aria', text: 'anyone smell brimstone?' },
    });
    await records.addRecordingEvent({
      recordingId: id,
      at: 1_000 + 5_000,
      event: 'chat',
      detail: { senderId: 'c', senderName: 'Carol', text: 'brimstone is a lie', to: 'a' },
    });
    // An out-of-character line is dropped before it reaches the timeline; search refuses one anyway.
    await records.addRecordingEvent({
      recordingId: id,
      at: 1_000 + 6_000,
      event: 'chat',
      detail: { senderId: 'a', senderName: 'Aria', text: 'brimstone pizza ooc', kind: 'ooc' },
    });
    expect((await search(player.token, 'brimstone')).body.hits).toEqual([]);
    const { body } = await search(dm.token, 'brimstone');
    expect(body.hits).toHaveLength(1);
    expect(body.hits[0]).toMatchObject({
      recordingId: id,
      source: 'chat',
      speakerName: 'Aria',
      atMs: 4_000,
    });
    expect(JSON.stringify(body)).not.toContain('Carol');
  });

  it('gives a player the summaries only, never what was said', async () => {
    await seed();
    const { body } = await search(player.token, 'dragon');
    expect(body.hits.map((h: { source: string }) => h.source)).toEqual(['summary']);
  });

  it('finds summaries too', async () => {
    await seed();
    const { body } = await search(player.token, 'party door');
    expect(
      body.hits.some(
        (h: { source: string; kind?: string }) => h.source === 'summary' && h.kind === 'session',
      ),
    ).toBe(true);
  });

  it('searches DM-only summaries for the DM and never for a player', async () => {
    await seed();
    const asDm = await search(dm.token, 'baron');
    expect(asDm.body.hits.some((h: { kind?: string }) => h.kind === 'dm-only')).toBe(true);
    const asPlayer = await search(player.token, 'baron');
    expect(asPlayer.body.hits).toEqual([]);
  });

  it('never finds what was said on a private track', async () => {
    const id = await seed();
    const tracks = await records.listTracks(id);
    const whisper = tracks.find((t) => t.private);
    // Even if text were somehow attached to it, the search must not surface it.
    if (backend.kind === 'memory') {
      (records as MemoryRecordsStore).segments.set(whisper!.id, [
        { startMs: 0, endMs: 1, text: 'secret plan about the dragon' },
      ]);
    }
    const { body } = await search(dm.token, 'secret plan');
    expect(body.hits).toEqual([]);
  });

  it('stays inside the campaign', async () => {
    await seed(otherCampaign);
    expect((await search(dm.token, 'dragon')).body.hits).toEqual([]);
  });

  it('rejects an empty or one-letter query, and treats query syntax as plain text', async () => {
    await seed();
    expect((await search(player.token, 'a')).status).toBe(400);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/recordings/search`, player.token)).status,
    ).toBe(400);
    const odd = await search(player.token, "dragon' OR 1=1 --; & | !");
    expect(odd.status).toBe(200);
  });
});

describe('deleting', () => {
  const remove = (id: string, token: string, c = campaign) =>
    call('DELETE', `/api/campaigns/${c}/recordings/${id}`, token);

  it('lets the DM delete a short session, and queues the worker to remove its audio and everything under it', async () => {
    const id = await seed();
    expect((await remove(id, dm.token)).status).toBe(202);
    const queued = await jobs.list();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ kind: DELETE_RECORDING_JOB, recordingId: id });
  });

  it('refuses a session of 30 minutes or more while the server is not in dev mode: the operator has the final say', async () => {
    const id = await seed(campaign, 1_000, DM_DELETE_MAX_MINUTES * 60_000);
    const res = await remove(id, dm.token);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/operator/);
    expect(await jobs.list()).toHaveLength(0);
  });

  it('lets the DM delete a long session when the server is in dev mode', async () => {
    devMode = true;
    try {
      // the app is built per test, so rebuild with the flag on
      await new Promise<void>((resolve) => server.close(() => resolve()));
      const store = await backend.reset();
      records =
        backend.kind === 'postgres' && backend.pool
          ? new PostgresRecordsStore(backend.pool)
          : new MemoryRecordsStore();
      jobs = new MemoryJobQueue();
      const app = createApp({ config: CONFIG, store, records, jobs, devMode });
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
      });
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      dm = await person('dm');
      campaign = (await call('POST', '/api/campaigns', dm.token, { name: 'Long' })).body.campaign
        .id;
      const id = await seed(campaign, 1_000, 4 * 60 * 60_000);
      expect((await remove(id, dm.token)).status).toBe(202);
      expect(await jobs.list()).toHaveLength(1);
    } finally {
      devMode = false;
    }
  });

  it('is the DM’s alone', async () => {
    const id = await seed();
    expect((await remove(id, player.token)).status).toBe(403);
    expect((await remove(id, outsider.token)).status).toBe(403);
    expect(
      (await call('GET', `/api/campaigns/${campaign}/recordings/${id}`, player.token)).status,
    ).toBe(200);
    expect(await jobs.list()).toHaveLength(0);
  });

  it('stays inside its own campaign', async () => {
    const id = await seed();
    expect((await remove(id, dm.token, otherCampaign)).status).toBe(404);
  });

  describe('the audio', () => {
    const confirm = (id: string, token: string) =>
      call('POST', `/api/campaigns/${campaign}/recordings/${id}/audio/delete`, token);

    it('is no longer the DM’s to delete: the old route answers, and queues nothing', async () => {
      const id = await seed();
      const res = await confirm(id, dm.token);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/operator/);
      expect(await jobs.list()).toHaveLength(0);
    });

    it('tells the DM, and not the players, when the audio is due to be deleted anyway', async () => {
      const id = await seed();
      await records.markAudioNotice(id, 5_000);
      const view = async (token: string) =>
        (await call('GET', `/api/campaigns/${campaign}/recordings`, token)).body.recordings[0];
      expect((await view(dm.token)).audioDeletedOn).toBe(5_000 + 3 * 86_400_000);
      expect((await view(player.token)).audioDeletedOn).toBeUndefined();
    });
  });

  it('refuses while a recording is still running or being processed', async () => {
    const id = await seed();
    await records.setRecordingStatus(id, 'processing');
    expect((await remove(id, dm.token)).status).toBe(409);
  });
});

describe('search on the shared index', () => {
  let passages: MemoryPassageStore;

  beforeEach(async () => {
    // The History search of a server with the shared index: the same app and accounts, with the search service wired in.
    await new Promise<void>((resolve) => server.close(() => resolve()));
    passages = new MemoryPassageStore();
    const recall = new MemoryRecallStore();
    const app = createApp({
      config: CONFIG,
      store: await backend.reset().then(() => backend.store),
      records,
      jobs,
      search: new CampaignSearch({
        passages,
        recall,
        embedder: {
          model: 'snowflake-arctic-embed:xs',
          where: 'local',
          embedDocuments: async () => [],
          embedQuery: async () => [],
        },
        settings: async () => DEFAULT_AI_SETTINGS,
      }),
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    dm = await person('dm2');
    player = await person('player2');
    campaign = (await call('POST', '/api/campaigns', dm.token, { name: 'Strahd' })).body.campaign
      .id;
    const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
    await call('POST', '/api/campaigns/join', player.token, { code });
  });

  const search = (token: string, q: string) =>
    call('GET', `/api/campaigns/${campaign}/recordings/search?q=${encodeURIComponent(q)}`, token);

  async function index(id: string) {
    const base = {
      campaignId: campaign,
      recordingId: id,
      atMs: null,
      mediaId: null,
      page: null,
      sourceIds: [],
      embedding: null,
      model: null,
      visibility: 'table' as const,
    };
    const put = (source: string, over: object) =>
      passages.replace(
        campaign,
        { source, ...('ref' in over ? { ref: over.ref as string } : {}) } as never,
        [{ ...base, source, ref: null, label: source, audience: 'dm', ...over } as never],
      );
    await put('transcript', {
      atMs: 2_500,
      text: 'The dragon sleeps beneath the bell, Bruno said',
    });
    await put('tale', { ref: 'session:', audience: 'members', text: 'The party woke a dragon' });
    await put('notes', { text: 'The dragon is bound to the bell' });
    await put('dm-summary', { text: 'The baron serves the dragon in secret' });
    await put('chat', { ref: 'm1', atMs: 100, text: 'Pat: the dragon is real' });
    await put('chat', { ref: 'm2', recordingId: null, text: 'Pat: dragon night is on Friday' });
    await put('handout', { ref: 'h1', audience: 'members', text: 'A dragon map' });
    await passages.refreshLexemes(campaign);
  }

  it('gives a player the tale and nothing else, with the session’s title and tab', async () => {
    const id = await seed(campaign, 4_000);
    await records.putSummary({
      recordingId: id,
      kind: 'session',
      subject: '',
      visibility: 'members',
      text: '# The Weeping Anchor\n\nThe party woke a dragon.',
      modelCalls: 1,
      createdAt: 10,
    });
    await index(id);
    const { status, body } = await search(player.token, 'dragon');
    expect(status).toBe(200);
    expect(body.hits).toHaveLength(1);
    expect(body.hits[0]).toMatchObject({
      recordingId: id,
      source: 'summary',
      kind: 'session',
      tab: 'tale',
      title: 'The Weeping Anchor',
      startedAt: 4_000,
    });
    expect((await search(player.token, 'baron')).body.hits).toEqual([]);
  });

  it('gives the DM what was said, typed and noted, in History’s own shape', async () => {
    const id = await seed(campaign, 4_000);
    await index(id);
    const { body } = await search(dm.token, 'dragon');
    const by = (source: string, kind?: string) =>
      body.hits.find(
        (h: { source: string; kind?: string }) => h.source === source && h.kind === kind,
      );
    expect(by('transcript')).toMatchObject({ recordingId: id, atMs: 2_500, tab: 'transcript' });
    expect(by('transcript').speakerName).toBeUndefined();
    expect(by('chat')).toMatchObject({ recordingId: id, atMs: 100 });
    expect(by('summary', 'session')).toMatchObject({ tab: 'tale' });
    expect(by('summary', 'notes')).toMatchObject({ tab: 'notes' });
    expect(by('summary', 'dm-only')).toMatchObject({ tab: 'notes' });
    // A handout is not a session's, and a chat line from outside any session has no session to open.
    expect(body.hits).toHaveLength(5);
  });

  it('refuses a stranger and a query that is too short, as before', async () => {
    const stranger = await person('stranger2');
    expect((await search(stranger.token, 'dragon')).status).toBe(403);
    expect((await search(dm.token, 'd')).status).toBe(400);
  });
});

describe('where the party ended up (0.9.3)', () => {
  const state = (current: number) => ({
    level: 5,
    hp: { current, max: 48, temp: 0 },
    conditions: [],
    deathSaves: { successes: 0, failures: 0, stable: false },
    limited: [],
    slots: [],
    hitDiceUsed: 0,
    inspiration: false,
    appearance: {},
  });

  /** A session with the scribe's notes, after which Thrain was on 4 of 48 hit points. */
  async function hurt() {
    const id = await seed();
    await records.putSummary({
      recordingId: id,
      kind: 'notes',
      subject: '',
      visibility: 'dm',
      text: '## Events\n- a fight',
      modelCalls: 1,
      createdAt: 9,
    });
    if (records instanceof MemoryRecordsStore) {
      records.stateHistories.set(id, [
        { characterId: 'c1', userId: player.id, name: 'Thrain', end: state(4) },
      ]);
    } else {
      const characterId = backend.newId();
      await backend.store.putCharacter({
        id: characterId,
        userId: player.id,
        campaignId: campaign,
        name: 'Thrain',
        className: null,
        race: null,
        level: null,
        avatarUrl: null,
        sourceUrl: null,
        syncedAt: null,
        sourceAvatar: null,
        sheet: null,
      });
      await backend.store.putCharacterSnapshot({
        recordingId: id,
        characterId,
        phase: 'end',
        state: state(4),
        takenAt: 9,
      });
    }
    return id;
  }

  const texts = async (id: string, who: Person) => {
    const { body } = await call('GET', `/api/campaigns/${campaign}/recordings/${id}`, who.token);
    return Object.fromEntries(
      (body.summaries as { kind: string; text: string }[]).map((s) => [s.kind, s.text]),
    );
  };
  const SECTION = '\n\n## Where the party ended up\n- Thrain: 4/48 HP';

  it('the DM reads exact state once, on the brief, which shares a tab with the notes', async () => {
    const read = await texts(await hurt(), dm);
    expect(read['dm-only']).toContain(SECTION);
    expect(read.notes).toBe('## Events\n- a fight');
    expect(read.session).not.toContain('4/48');
  });

  it('a player sees neither the lines nor any number', async () => {
    const read = await texts(await hurt(), player);
    expect(Object.keys(read)).toEqual(['session']);
    expect(JSON.stringify(read)).not.toMatch(/4\/48|Where the party ended up/);
  });

  it('puts it on the notes when there is no brief', async () => {
    const id = await hurt();
    const notes = (await records.getSummary(id, 'notes', ''))!;
    expect(withState([notes], await records.characterStates(id))[0]!.text).toBe(
      `## Events\n- a fight${SECTION}`,
    );
  });

  it('the stored summary is unchanged', async () => {
    const id = await hurt();
    await texts(id, dm);
    const stored = await records.getSummary(id, 'dm-only', '');
    expect(stored?.text).not.toContain('4/48');
  });
});
