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

  it('reads every listed session\u2019s summary openings and audio counts in one go', async () => {
    const summary = (kind: 'session' | 'dm-only', text: string) => ({
      recordingId,
      kind,
      subject: '',
      visibility: kind === 'session' ? ('members' as const) : ('dm' as const),
      text,
      modelCalls: 1,
      createdAt: 3,
    });
    await store.putSummary(
      summary('session', `  # The Drowned Crypt\n${'long tale '.repeat(500)}`),
    );
    await store.putSummary(summary('dm-only', 'brief'));
    const heads = await store.listSummaryHeads([recordingId, randomUUID()]);
    expect(heads.map((h) => h.kind).sort()).toEqual(['dm-only', 'session']);
    const tale = heads.find((h) => h.kind === 'session')!;
    expect(tale.text.startsWith('# The Drowned Crypt')).toBe(true);
    expect(tale.text.length).toBe(400);
    expect(await store.listSummaryHeads([])).toEqual([]);

    const a = track();
    await store.putTrack(a);
    await store.putTrack(track());
    await store.markTrackPurged(a.id, 9);
    expect(await store.countTrackAudio([recordingId])).toEqual(
      new Map([[recordingId, { tracks: 2, purged: 1 }]]),
    );
  });

  it('tells only the DM that a session could not be processed', async () => {
    const campaignId = (await store.getRecording(recordingId))!.campaignId;
    const user = async (role: 'dm' | 'player') => {
      const id = randomUUID();
      await db.pool.query(
        `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at)
         VALUES ($1, $2, 'x', 'v1', 1, 1)`,
        [id, `${id}@example.test`],
      );
      await db.pool.query(
        'INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES ($1, $2, $3, 1)',
        [campaignId, id, role],
      );
      return id;
    };
    const dm = await user('dm');
    await user('player');
    await store.notifyProcessingFailed(recordingId, 7);
    const { rows } = await db.pool.query(
      `SELECT user_id, kind FROM notifications WHERE data->>'recordingId' = $1`,
      [recordingId],
    );
    expect(rows).toEqual([{ user_id: dm, kind: 'summary.failed' }]);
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

    it('saves relations with the entries, one fact for a pair, updated when it changes', async () => {
      const rec = await recording();
      const rec2 = await recording();
      const fresh = (name: string) => ({
        id: randomUUID(),
        kind: 'npc' as const,
        name,
        aliases: [],
        gist: 'x',
        firstRecordingId: rec,
        firstSeen: 1,
        lastSeen: 1,
        timesSeen: 1,
      });
      await store.saveMemory(campaign, rec, [fresh('Pim Bell'), fresh('Mabel Thrupp')], 1, {
        relations: [
          { from: 'Pim Bell', to: 'Mabel Thrupp', fact: 'ferried by' },
          { from: 'Pim Bell', to: 'Nobody Known', fact: 'dropped: no such entry' },
        ],
      });
      await store.saveMemory(campaign, rec2, [], 2, {
        relations: [{ from: 'Pim Bell', to: 'Mabel Thrupp', fact: 'now owes her money' }],
      });
      const { rows } = await db.pool.query(
        `SELECT f.term AS "from", t.term AS "to", r.fact, r.first_recording_id, r.last_recording_id
           FROM glossary_relations r JOIN glossary_terms f ON f.id = r.from_id JOIN glossary_terms t ON t.id = r.to_id
          WHERE r.campaign_id = $1`,
        [campaign],
      );
      const listed = await store.listMemoryRelations(campaign);
      expect(listed.map((r) => [r.fact, r.fromNotes])).toEqual([['now owes her money', false]]);
      // With no session on it, a link came from the DM's notes; a session re-teaching it makes it the table's.
      await db.pool.query(
        'UPDATE glossary_relations SET last_recording_id = NULL WHERE campaign_id = $1',
        [campaign],
      );
      expect((await store.listMemoryRelations(campaign)).map((r) => r.fromNotes)).toEqual([true]);
      expect(rows).toEqual([
        {
          from: 'Pim Bell',
          to: 'Mabel Thrupp',
          fact: 'now owes her money',
          first_recording_id: rec,
          last_recording_id: rec2,
        },
      ]);
    });

    it('keeps a near-miss name as a suggestion once, and does not bring a dismissed one back', async () => {
      const rec = await recording();
      const rec2 = await recording();
      const [osric] = await store.listMemory(campaign);
      const near = {
        entryId: osric!.id,
        name: 'Osrick Fennwater',
        kind: 'npc' as const,
        aliases: [],
        gist: 'x',
      };
      await store.saveMemory(campaign, rec, [], 1, { suggestions: [near, near] });
      await db.pool.query(`UPDATE glossary_suggestions SET status = 'dismissed'`);
      await store.saveMemory(campaign, rec2, [], 2, { suggestions: [near] });
      const { rows } = await db.pool.query(
        'SELECT name, kind, status, entry_id FROM glossary_suggestions WHERE campaign_id = $1',
        [campaign],
      );
      expect(rows).toEqual([
        { name: 'Osrick Fennwater', kind: 'person', status: 'dismissed', entry_id: osric!.id },
      ]);
    });

    it('refuses a suggestion about another campaign’s entry', async () => {
      const rec = await recording();
      const [osric] = await store.listMemory(campaign);
      const other = await db.campaign();
      const otherRec = randomUUID();
      await db.pool.query(
        `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status) VALUES ($1, $2, 1, 1, 'processed')`,
        [otherRec, other],
      );
      await store.saveMemory(other, otherRec, [], 1, {
        suggestions: [{ entryId: osric!.id, name: 'Osrick', kind: 'npc', aliases: [], gist: 'x' }],
      });
      expect((await db.pool.query('SELECT 1 FROM glossary_suggestions')).rowCount).toBe(0);
      void rec;
    });

    it('finds what the DM opened in Recall, hands on only table passages no entry names, and promotes once', async () => {
      const [osric] = await store.listMemory(campaign);
      const p = (visibility: 'table' | 'dm', text: string) => {
        const id = randomUUID();
        return db.pool
          .query(
            `INSERT INTO recall_passages (id, campaign_id, source, label, visibility, audience, text, created_at)
             VALUES ($1, $2, 'notes', 'Session 1', $3, 'dm', $4, 1)`,
            [id, campaign, visibility, text],
          )
          .then(() => id);
      };
      const open = await p('table', 'Vasco sold rope. '.repeat(200));
      const secret = await p('dm', 'The bell is cursed.');
      const named = await p('table', 'Osric rang the bell.');
      await db.pool.query(
        'INSERT INTO glossary_evidence (entry_id, passage_id, campaign_id) VALUES ($1, $2, $3)',
        [osric!.id, named, campaign],
      );
      const mark = (passageId: string | null, entryId: string | null, day: string) => {
        const id = randomUUID();
        return db.pool
          .query(
            `INSERT INTO recall_marks (id, campaign_id, dm_user_id, passage_id, entry_id, day, opened_at)
             VALUES ($1, $2, $3, $4, $5, $6, 1)`,
            [id, campaign, randomUUID(), passageId, entryId, day],
          )
          .then(() => id);
      };
      const ids = [
        await mark(open, null, '2026-12-01'),
        await mark(secret, null, '2026-12-01'),
        await mark(named, null, '2026-12-01'),
        await mark(null, osric!.id, '2026-12-01'),
        await mark(null, osric!.id, '2026-12-02'),
      ];
      const found = await store.pendingRecallMarks(campaign);
      expect(found.markIds.sort()).toEqual([...ids].sort());
      expect(found.entryIds).toEqual([osric!.id]);
      expect(found.passages.map((x) => x.id)).toEqual([open]);
      expect(found.passages[0]!.text.length).toBeLessThanOrEqual(1200);
      await store.promoteRecallMarks(ids, 99);
      await store.promoteRecallMarks(ids, 100);
      const { rows } = await db.pool.query(
        'SELECT times_recalled FROM glossary_terms WHERE id = $1',
        [osric!.id],
      );
      expect(rows[0].times_recalled).toBe(2);
      expect((await store.pendingRecallMarks(campaign)).markIds).toEqual([]);
    });

    it('lists and writes threads as entries of their own kind', async () => {
      const rec = await recording();
      await store.saveMemory(
        campaign,
        rec,
        [
          {
            id: randomUUID(),
            kind: 'thread',
            name: 'Who rings the bell?',
            aliases: [],
            gist: 'unknown',
            firstRecordingId: rec,
            firstSeen: 1,
            lastSeen: 1,
            timesSeen: 1,
          },
        ],
        1,
      );
      expect(
        (await store.listMemory(campaign)).find((e) => e.name === 'Who rings the bell?')?.kind,
      ).toBe('thread');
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

    it('holds what a session said of a DM’s entry as a suggested update, leaving the gist (0.8.4)', async () => {
      const rec = await recording();
      const [osric] = await store.listMemory(campaign);
      await store.saveMemory(
        campaign,
        rec,
        [{ ...osric!, proposedGist: 'Owes the party a hundred gold.', timesSeen: 2, lastSeen: 60 }],
        60,
      );
      const { rows } = await db.pool.query(
        `SELECT gist, pending_gist, pending_gist_recording_id FROM glossary_terms WHERE id = $1`,
        [osric!.id],
      );
      expect(rows[0]).toEqual({
        gist: 'The DM’s words.',
        pending_gist: 'Owes the party a hundred gold.',
        pending_gist_recording_id: rec,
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

    it('never tells Whisper the name of loot that is still on the DM’s shelf', async () => {
      await db.pool.query(
        `INSERT INTO loot_items (id, campaign_id, name, dropped_at) VALUES ($1, $3, 'Sunblade', 1), ($2, $3, 'Betrayer Crown', NULL)`,
        [randomUUID(), randomUUID(), campaign],
      );
      const terms = (await store.campaignVocabulary(campaign)).map((t) => t.term);
      expect(terms).toContain('Sunblade');
      expect(terms).not.toContain('Betrayer Crown');
    });

    it('tells Whisper the DM’s terms, then the names the sessions have confirmed, and never their nicknames', async () => {
      const add = (
        term: string,
        kind: string,
        over: { seen?: number; recalled?: number; aliases?: string[] },
      ) =>
        db.pool.query(
          `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, source, dm_owned, times_seen, times_recalled)
           VALUES ($1, $2, $3, $4, $5::jsonb, 'approved', 1, 'session', false, $6, $7)`,
          [
            randomUUID(),
            campaign,
            term,
            kind,
            JSON.stringify(over.aliases ?? []),
            over.seen ?? 1,
            over.recalled ?? 0,
          ],
        );
      await add('Pell', 'person', { seen: 1 });
      await add('Vasco Rope', 'person', { seen: 2, aliases: ['the trader'] });
      await add('Greywick', 'place', { seen: 1, recalled: 1 });
      await add('Who is the Hand', 'thread', { seen: 9 });
      await add('Find the bell', 'quest', { seen: 9 });
      const vocab = await store.campaignVocabulary(campaign);
      const terms = vocab.map((t) => t.term);
      expect(terms).toContain('Osric Fennwater');
      expect(terms).toEqual(expect.arrayContaining(['Vasco Rope', 'Greywick']));
      for (const left of ['Pell', 'Who is the Hand', 'Find the bell'])
        expect(terms).not.toContain(left);
      // The DM's own come first, and a learned name's nicknames are never treated as known mis-hearings.
      expect(terms.indexOf('Osric Fennwater')).toBeLessThan(terms.indexOf('Vasco Rope'));
      expect(vocab.find((t) => t.term === 'Vasco Rope')!.aliases).toEqual([]);
    });

    it('keeps the pieces of the notes pass, and drops them when the work is asked for again (0.8.5)', async () => {
      const recordingId = await recording();
      await store.putNotesChunk(recordingId, '', {
        index: 0,
        hash: 'h0',
        notes: '## Events\n- One.',
      });
      await store.putNotesChunk(recordingId, '', {
        index: 1,
        hash: 'h1',
        notes: '## Events\n- Two.',
      });
      await store.putNotesChunk(recordingId, '1', {
        index: 0,
        hash: 'c0',
        notes: '## Events\n- Part one.',
      });
      await store.putChapterNotesCache(recordingId, '1', '## Events\n- Chapter one.');
      expect(await store.listNotesChunks(recordingId, '')).toEqual([
        { index: 0, hash: 'h0', notes: '## Events\n- One.' },
        { index: 1, hash: 'h1', notes: '## Events\n- Two.' },
      ]);

      // A reprocess asks for the work again, with or without --retranscribe: every saved piece goes. Retries of a
      // job that failed do not come through here, so they still resume.
      await store.resetForReprocess(recordingId, { transcripts: false });
      expect(await store.listNotesChunks(recordingId, '')).toEqual([]);
      expect(await store.listNotesChunks(recordingId, '1')).toEqual([]);
      expect(await store.getChapterNotesCache(recordingId, '1')).toBeUndefined();
    });

    it('returns start, end and the previous session\u2019s end', async () => {
      const campaignId = await db.campaign('Barovia');
      const session = async (startedAt: number) => {
        const id = randomUUID();
        await store.putRecording({ id, campaignId, startedAt, stoppedAt: null, status: 'stopped' });
        return id;
      };
      const [older, last, now, later] = [
        await session(10),
        await session(20),
        await session(30),
        await session(40),
      ];
      const userId = randomUUID();
      const characterId = randomUUID();
      await db.pool.query(
        `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at)
       VALUES ($1, $2, 'Pat', '1', 1, 1)`,
        [userId, `${userId}@x.test`],
      );
      await db.pool.query(
        `INSERT INTO characters (id, user_id, campaign_id, name) VALUES ($1, $2, $3, 'Thrain')`,
        [characterId, userId, campaignId],
      );
      const snap = (recordingId: string, phase: 'start' | 'end', level: number) =>
        db.pool.query(
          `INSERT INTO character_snapshots (recording_id, character_id, phase, state, taken_at)
         VALUES ($1, $2, $3, $4, 1)`,
          [recordingId, characterId, phase, JSON.stringify({ level })],
        );
      await snap(older, 'end', 1);
      await snap(last, 'end', 2);
      await snap(now, 'start', 3);
      await snap(now, 'end', 4);
      await snap(later, 'end', 5);
      // Read while it ran, saved out of order: they come back oldest first.
      for (const at of [200, 100])
        await db.pool.query(
          `INSERT INTO character_snapshots (recording_id, character_id, phase, state, taken_at, reading)
         VALUES ($1, $2, 'during', $3, $4, $4)`,
          [now, characterId, JSON.stringify({ level: at }), at],
        );

      expect(await store.characterStates(now)).toEqual([
        {
          characterId,
          userId,
          name: 'Thrain',
          previous: { level: 2 },
          start: { level: 3 },
          during: [{ level: 100 }, { level: 200 }],
          end: { level: 4 },
        },
      ]);
      expect(await store.characterStates(await session(50))).toEqual([]);
    });
  },
);
