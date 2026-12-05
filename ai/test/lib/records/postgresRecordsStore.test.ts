import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { RecordingTrack } from '../../../src/types/index.js';
import { openTestDb, TEST_DATABASE_URL, type TestDb } from '../../../src/lib/testing.js';
import { PostgresJobQueue } from '../../../src/lib/jobs/postgresQueue.js';
import { PostgresRecordsStore } from '../../../src/lib/records/postgresRecordsStore.js';

/** Real-database behaviour: the privacy trigger, atomic transcripts, and read isolation. */
describe.skipIf(TEST_DATABASE_URL === undefined)('PostgresRecordsStore', () => {
  let db: TestDb;
  let store: PostgresRecordsStore;
  let recordingId: string;

  const track = (extra: Partial<RecordingTrack> = {}): RecordingTrack => ({
    id: randomUUID(),
    recordingId,
    speakerId: 'alice',
    speakerName: 'Aria',
    filePath: '/a.ogg',
    startOffsetMs: 0,
    private: false,
    transcribedAt: null,
    ...extra,
  });

  // top-level await is not available inside describe; open lazily
  beforeEach(async () => {
    db ??= await openTestDb();
    await db.reset();
    store = new PostgresRecordsStore(db.pool);
    recordingId = randomUUID();
    await store.putRecording({
      id: recordingId,
      campaignId: await db.campaign('Strahd'),
      startedAt: 1,
      stoppedAt: 2,
      status: 'stopped',
    });
  });
  afterAll(async () => {
    await db?.close();
  });

  it('round-trips a transcript with its offsets and marks the track transcribed', async () => {
    const t = track({ startOffsetMs: 2500 });
    await store.putTrack(t);
    await store.saveTrackTranscript(
      t.id,
      [
        { startMs: 0, endMs: 1500, text: 'I open the door.' },
        { startMs: 2000, endMs: 3000, text: 'It creaks.' },
      ],
      9000,
    );
    const [transcript] = await store.listTranscripts(recordingId);
    expect(transcript?.startOffsetMs).toBe(2500);
    expect(transcript?.segments.map((s) => s.text)).toEqual(['I open the door.', 'It creaks.']);
    expect((await store.listTracks(recordingId))[0]?.transcribedAt).toBe(9000);
  });

  it('round-trips a chapter notes cache entry, and lets a later write replace it', async () => {
    expect(await store.getChapterNotesCache(recordingId, '1')).toBeUndefined();
    await store.putChapterNotesCache(recordingId, '1', '## Events\n- the party arrives');
    expect(await store.getChapterNotesCache(recordingId, '1')).toBe(
      '## Events\n- the party arrives',
    );
    await store.putChapterNotesCache(recordingId, '1', '## Events\n- the party arrives and fights');
    expect(await store.getChapterNotesCache(recordingId, '1')).toBe(
      '## Events\n- the party arrives and fights',
    );
    // A different chapter of the same recording is its own entry.
    expect(await store.getChapterNotesCache(recordingId, '2')).toBeUndefined();
  });

  it('keeps the timeline in order, with the detail of sound and scene events', async () => {
    await store.addRecordingEvent({ recordingId, at: 10, event: 'started' });
    await store.addRecordingEvent({
      recordingId,
      at: 20,
      event: 'sound',
      detail: { action: 'play', soundId: 's1', mode: 'oneshot' },
    });
    await store.addRecordingEvent({
      recordingId,
      at: 30,
      event: 'scene',
      detail: { action: 'start', name: 'Crypt' },
    });
    expect(await store.listRecordingEvents(recordingId)).toEqual([
      { recordingId, at: 10, event: 'started' },
      {
        recordingId,
        at: 20,
        event: 'sound',
        detail: { action: 'play', soundId: 's1', mode: 'oneshot' },
      },
      { recordingId, at: 30, event: 'scene', detail: { action: 'start', name: 'Crypt' } },
    ]);
  });

  it('replaces an earlier transcript rather than appending to it', async () => {
    const t = track();
    await store.putTrack(t);
    await store.saveTrackTranscript(t.id, [{ startMs: 0, endMs: 1, text: 'old' }], 1);
    await store.saveTrackTranscript(t.id, [{ startMs: 0, endMs: 1, text: 'new' }], 2);
    expect((await store.listTranscripts(recordingId))[0]?.segments).toEqual([
      { startMs: 0, endMs: 1, text: 'new' },
    ]);
  });

  it('refuses to store a transcript for a private track, and leaves nothing behind', async () => {
    const whisper = track({ private: true });
    await store.putTrack(whisper);
    await expect(
      store.saveTrackTranscript(whisper.id, [{ startMs: 0, endMs: 1, text: 'secret' }], 1),
    ).rejects.toThrow(/private/);
    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM transcript_segments');
    expect(rows[0].n).toBe(0);
  });

  it('the database itself rejects a segment for a private track, even bypassing the store', async () => {
    const whisper = track({ private: true });
    await store.putTrack(whisper);
    await expect(
      db.pool.query(
        "INSERT INTO transcript_segments (track_id, seq, start_ms, end_ms, text) VALUES ($1, 0, 0, 1, 'x')",
        [whisper.id],
      ),
    ).rejects.toThrow(/private/);
  });

  it('never lists a private track, even if it was flagged private after being transcribed', async () => {
    const t = track();
    await store.putTrack(t);
    await store.saveTrackTranscript(t.id, [{ startMs: 0, endMs: 1, text: 'hello' }], 1);
    await store.putTrack({ ...t, private: true, transcribedAt: 1 });
    expect(await store.listTranscripts(recordingId)).toEqual([]);
  });

  it('is atomic: a failure part-way through leaves the previous transcript intact', async () => {
    const t = track();
    await store.putTrack(t);
    await store.saveTrackTranscript(t.id, [{ startMs: 0, endMs: 1, text: 'keep me' }], 1);
    await expect(
      // a non-numeric time makes the second insert fail after the delete and the first insert
      store.saveTrackTranscript(
        t.id,
        [
          { startMs: 0, endMs: 1, text: 'fine' },
          { startMs: Number.NaN, endMs: 1, text: 'bad' },
        ],
        2,
      ),
    ).rejects.toThrow();
    expect((await store.listTranscripts(recordingId))[0]?.segments[0]?.text).toBe('keep me');
  });

  it('upserts summaries per (recording, kind, subject) and enforces that dm-only means dm', async () => {
    const base = { recordingId, subject: '', modelCalls: 1, createdAt: 1 };
    await store.putSummary({ ...base, kind: 'session', visibility: 'members', text: 'one' });
    await store.putSummary({ ...base, kind: 'session', visibility: 'members', text: 'two' });
    expect((await store.getSummary(recordingId, 'session', ''))?.text).toBe('two');
    await expect(
      store.putSummary({ ...base, kind: 'dm-only', visibility: 'members', text: 'leak' }),
    ).rejects.toThrow();
  });

  it('stores chapter and character summaries, one per subject', async () => {
    const base = { recordingId, modelCalls: 1, createdAt: 1, visibility: 'members' as const };
    await store.putSummary({ ...base, kind: 'chapter', subject: '1', text: 'part one' });
    await store.putSummary({ ...base, kind: 'chapter', subject: '2', text: 'part two' });
    await store.putSummary({ ...base, kind: 'character', subject: 'Aria', text: 'Aria did it' });
    const all = await store.listSummaries(recordingId);
    expect(all.map((s) => `${s.kind}:${s.subject}`).sort()).toEqual([
      'chapter:1',
      'chapter:2',
      'character:Aria',
    ]);
  });

  it('lists the players of a campaign, never its DM', async () => {
    const rec = await store.getRecording(recordingId);
    const campaign = rec?.campaignId ?? '';
    const ids: Record<string, string> = {};
    for (const [name, role] of [
      ['dm', 'dm'],
      ['p1', 'player'],
      ['p2', 'player'],
    ] as const) {
      ids[name] = randomUUID();
      await db.pool.query(
        `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at) VALUES ($1, $2, $3, '1', 1, 1)`,
        [ids[name], `${name}-${ids[name]}@x.test`, name],
      );
      await db.pool.query(
        `INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES ($1, $2, $3, 1)`,
        [campaign, ids[name], role],
      );
    }
    expect((await store.playerIds(campaign)).sort()).toEqual([ids.p1, ids.p2].sort());
  });

  it('reads campaign name and AI settings (with defaults for a fresh database)', async () => {
    expect((await store.getAiSettings()).fallback.afterSeconds).toBe(600);
    const rec = await store.getRecording(recordingId);
    expect(await store.campaignName(rec?.campaignId ?? '')).toBe('Strahd');
  });

  it('reads the online-user count the backend mirrors, 0 for a fresh instance', async () => {
    expect(await store.onlineUserCount()).toBe(0);
    await db.pool.query('UPDATE instance_runtime SET online_users = $1 WHERE id = 1', [2]);
    expect(await store.onlineUserCount()).toBe(2);
  });
});

describe.skipIf(TEST_DATABASE_URL === undefined)('which models a job used, on Postgres', () => {
  let db: TestDb;
  beforeEach(async () => {
    db ??= await openTestDb();
    await db.reset();
  });

  it('keeps what a job used, replaces it on the next attempt, and gives it back with the job', async () => {
    const queue = new PostgresJobQueue(db.pool);
    const store = new PostgresRecordsStore(db.pool);
    const job = await queue.enqueue({ kind: 'process-recording' }, 1);
    expect((await queue.get(job.id))?.models ?? null).toBeNull();
    await store.setJobModels(job.id, {
      transcription: 'Whisper (local)',
      scribe: 'qwen3:8b (local)',
      bard: 'qwen3:8b (local)',
    });
    expect((await queue.get(job.id))?.models).toEqual({
      transcription: 'Whisper (local)',
      scribe: 'qwen3:8b (local)',
      bard: 'qwen3:8b (local)',
    });
    await store.setJobModels(job.id, {
      transcription: 'large-v3-turbo (remote)',
      scribe: 'qwen3:4b (local)',
      bard: 'qwen3:4b (local)',
      fellBack: ['llm'],
    });
    expect((await queue.get(job.id))?.models?.fellBack).toEqual(['llm']);
    expect((await queue.get(job.id))?.models?.transcription).toBe('large-v3-turbo (remote)');
  });
});

describe.skipIf(TEST_DATABASE_URL === undefined)('notifySummaryReady on Postgres', () => {
  it('stores one unread notification per member of the campaign, and none for other campaigns', async () => {
    const d = await openTestDb();
    try {
      const store = new PostgresRecordsStore(d.pool);
      const campaign = await d.campaign('Strahd');
      const elsewhere = await d.campaign('Other');
      const user = async (name: string, campaignId: string) => {
        const id = randomUUID();
        await d.pool.query(
          `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at) VALUES ($1, $2, $3, '1', 1, 1)`,
          [id, `${name}@x.test`, name],
        );
        await d.pool.query(
          `INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES ($1, $2, 'player', 1)`,
          [campaignId, id],
        );
        return id;
      };
      const alice = await user('alice', campaign);
      const bob = await user('bob', campaign);
      const carol = await user('carol', elsewhere);
      const recordingId = randomUUID();
      await store.putRecording({
        id: recordingId,
        campaignId: campaign,
        startedAt: 1,
        stoppedAt: 2,
        status: 'processed',
      });
      await store.notifySummaryReady(recordingId, 99);
      const { rows } = await d.pool.query(
        `SELECT user_id, kind, read_at, pushed_at, data->>'recordingId' AS rec FROM notifications ORDER BY user_id`,
      );
      expect(rows.map((r) => r.user_id).sort()).toEqual([alice, bob].sort());
      expect(
        rows.every(
          (r) =>
            r.kind === 'summary.ready' &&
            r.read_at === null &&
            r.pushed_at === null &&
            r.rec === recordingId,
        ),
      ).toBe(true);
      expect(rows.some((r) => r.user_id === carol)).toBe(false);
    } finally {
      await d.close();
    }
  });
});

describe.skipIf(TEST_DATABASE_URL === undefined)('audio purge warnings on Postgres', () => {
  it('warns the campaign’s DM and nobody else, once, with the date the audio goes', async () => {
    const d = await openTestDb();
    try {
      const store = new PostgresRecordsStore(d.pool);
      const campaign = await d.campaign('Strahd');
      const user = async (name: string, role: 'dm' | 'player') => {
        const id = randomUUID();
        await d.pool.query(
          `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at) VALUES ($1, $2, $3, '1', 1, 1)`,
          [id, `${name}@x.test`, name],
        );
        await d.pool.query(
          `INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES ($1, $2, $3, 1)`,
          [campaign, id, role],
        );
        return id;
      };
      const dm = await user('dana', 'dm');
      await user('alice', 'player');
      const recordingId = randomUUID();
      await store.putRecording({
        id: recordingId,
        campaignId: campaign,
        startedAt: 1,
        stoppedAt: 2,
        status: 'processed',
      });

      await store.markAudioNotice(recordingId, 500);
      await store.markAudioNotice(recordingId, 900); // the first warning stands
      expect((await store.getRecording(recordingId))?.audioNoticeAt).toBe(500);

      await store.notifyAudioPurgeSoon(recordingId, 12345, 500);
      const { rows } = await d.pool.query(
        `SELECT user_id, kind, (data->>'purgeAt')::bigint AS purge_at FROM notifications`,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: dm, kind: 'audio.purge' });
      expect(Number(rows[0].purge_at)).toBe(12345);
    } finally {
      await d.close();
    }
  });
});

describe.skipIf(TEST_DATABASE_URL === undefined)(
  'campaign memory in the glossary (0.8.0), on Postgres',
  () => {
    let db: TestDb;
    let store: PostgresRecordsStore;
    let campaign: string;
    beforeEach(async () => {
      db ??= await openTestDb();
      await db.reset();
      store = new PostgresRecordsStore(db.pool);
      campaign = await db.campaign('Saltmarrow');
      await db.pool.query(
        `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, gist)
       VALUES ($1, $2, 'Osric Fennwater', 'person', '["Osric"]', 'approved', 1, 'The DM’s words.')`,
        [randomUUID(), campaign],
      );
    });

    const recording = async () => {
      const id = randomUUID();
      await store.putRecording({
        id,
        campaignId: campaign,
        startedAt: 1,
        stoppedAt: 2,
        status: 'stopped',
      });
      return id;
    };

    it('reads the DM’s terms as memory, in memory’s own kinds', async () => {
      const [osric] = await store.listMemory(campaign);
      expect(osric).toMatchObject({
        name: 'Osric Fennwater',
        kind: 'npc',
        dmOwned: true,
        visibility: 'dm',
      });
    });

    it('writes a new entry as one the sessions taught, and leaves the DM’s text alone', async () => {
      const rec = await recording();
      const [osric] = await store.listMemory(campaign);
      await store.saveMemory(
        campaign,
        rec,
        [
          { ...osric!, gist: 'AI words', aliases: ['the ringer'], timesSeen: 4, lastSeen: 50 },
          {
            id: randomUUID(),
            kind: 'location',
            name: 'Greywick Light',
            aliases: [],
            gist: 'the lighthouse',
            firstRecordingId: rec,
            firstSeen: 50,
            lastSeen: 50,
            timesSeen: 1,
          },
        ],
        50,
      );
      const { rows } = await db.pool.query(
        `SELECT term, kind, gist, aliases, source, visibility, dm_owned, times_seen, last_recording_id
         FROM glossary_terms WHERE campaign_id = $1 ORDER BY term`,
        [campaign],
      );
      expect(rows[0]).toMatchObject({
        term: 'Greywick Light',
        kind: 'place',
        source: 'session',
        visibility: 'table',
        dm_owned: false,
        last_recording_id: rec,
      });
      expect(rows[1]).toMatchObject({
        term: 'Osric Fennwater',
        gist: 'The DM’s words.',
        aliases: ['Osric'],
        times_seen: 4,
        last_recording_id: rec,
      });
    });

    it('only forgets entries the sessions taught', async () => {
      await db.pool.query(
        `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, source, dm_owned)
       VALUES ($1, $2, 'Pell', 'person', '[]', 'approved', 1, 'session', false)`,
        [randomUUID(), campaign],
      );
      expect(await store.forgetMemory(campaign, 'pell')).toBe(1);
      expect(await store.forgetMemory(campaign, 'osric')).toBe(0);
    });

    it('tells Whisper only the DM’s own terms (memory names wait for 0.8.1)', async () => {
      await db.pool.query(
        `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, source, dm_owned)
       VALUES ($1, $2, 'Pell', 'person', '[]', 'approved', 1, 'session', false)`,
        [randomUUID(), campaign],
      );
      const terms = (await store.campaignVocabulary(campaign)).map((t) => t.term);
      expect(terms).toContain('Osric Fennwater');
      expect(terms).not.toContain('Pell');
    });
  },
);
