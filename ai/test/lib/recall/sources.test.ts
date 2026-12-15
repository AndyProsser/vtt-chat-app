import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { PostgresRecallSources } from '../../../src/lib/recall/sources.js';
import { openTestDb, TEST_DATABASE_URL, type TestDb } from '../../../src/lib/testing.js';

// What the indexer reads, from the real tables: privacy is in these queries (and the passage trigger behind them).
describe.skipIf(TEST_DATABASE_URL === undefined)('PostgresRecallSources', () => {
  let db: TestDb;
  let sources: PostgresRecallSources;
  let campaign: string;
  const ids = { dm: randomUUID(), pc: randomUUID(), r1: randomUUID(), r2: randomUUID() };

  beforeEach(async () => {
    db ??= await openTestDb();
    await db.reset();
    await db.pool.query('TRUNCATE users, recall_index_state CASCADE');
    sources = new PostgresRecallSources(db.pool);
    campaign = await db.campaign('Saltmarrow');
    const q = (sql: string, args: unknown[]) => db.pool.query(sql, args);
    for (const [id, email] of [
      [ids.dm, 'dm@example.com'],
      [ids.pc, 'pc@example.com'],
    ])
      await q(
        `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at) VALUES ($1, $2, 'X', '1', 1, 1)`,
        [id, email],
      );
    for (const [id, at] of [
      [ids.r1, 10],
      [ids.r2, 20],
    ] as const)
      await q(
        `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status) VALUES ($1, $2, $3, $3, 'processed')`,
        [id, campaign, at],
      );
    const track = async (priv: boolean, text: string) => {
      const t = randomUUID();
      await q(
        `INSERT INTO recording_tracks (id, recording_id, speaker_id, speaker_name, file_path, start_offset_ms, private)
         VALUES ($1, $2, $3, 'Pat', '/a.ogg', 0, $4)`,
        [t, ids.r2, ids.pc, priv],
      );
      if (!priv)
        await q(
          `INSERT INTO transcript_segments (track_id, seq, start_ms, end_ms, text) VALUES ($1, 0, 0, 1, $2)`,
          [t, text],
        );
    };
    await track(false, 'Osric, he said his name was.');
    await track(true, '');
    await q(
      `INSERT INTO chat_messages (id, campaign_id, sender_id, sender_name, text, at) VALUES ($1, $2, $3, 'Pat', 'to the table', 5)`,
      [randomUUID(), campaign, ids.pc],
    );
    await q(
      `INSERT INTO chat_messages (id, campaign_id, sender_id, sender_name, recipient_id, text, at)
       VALUES ($1, $2, $3, 'Pat', $4, 'a whisper', 6)`,
      [randomUUID(), campaign, ids.pc, ids.dm],
    );
    await q(
      `INSERT INTO handouts (id, campaign_id, title, kind, body, visibility, created_at) VALUES
         ($1, $3, 'For all', 'text', 'Everyone sees this.', 'all', 1),
         ($2, $3, 'For one', 'text', 'Only Ghorrim.', 'some', 1)`,
      [randomUUID(), randomUUID(), campaign],
    );
  });
  afterAll(() => db?.close());

  it('reads a session’s lines from public tracks only, and knows its number', async () => {
    const parts = await sources.recordingParts(ids.r2);
    expect(parts?.number).toBe(2);
    expect(parts?.lines.map((l) => l.text)).toEqual(['Osric, he said his name was.']);
  });

  it('reads table chat and never a whisper', async () => {
    const parts = await sources.campaignParts(campaign);
    expect(parts?.chat.map((c) => c.text)).toEqual(['to the table']);
  });

  it('knows which handouts went to the whole party', async () => {
    const parts = await sources.campaignParts(campaign);
    const by = Object.fromEntries(parts!.handouts.map((h) => [h.title, h.toParty]));
    expect(by).toEqual({ 'For all': true, 'For one': false });
  });

  it('lists campaigns never indexed, or indexed with another model', async () => {
    expect(await sources.campaignsToIndex('snowflake-arctic-embed:xs', 256)).toContain(campaign);
    await sources.setIndexState(campaign, 'snowflake-arctic-embed:xs', 256, 1);
    expect(await sources.campaignsToIndex('snowflake-arctic-embed:xs', 256)).not.toContain(
      campaign,
    );
    expect(await sources.campaignsToIndex('other-model', 256)).toContain(campaign);
  });

  it('reads the tales members may read, and not the DM brief or the scribe’s notes', async () => {
    const put = (kind: string, subject: string, visibility: string, text: string) =>
      db.pool.query(
        `INSERT INTO summaries (id, recording_id, kind, subject, visibility, text, created_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 1)`,
        [ids.r2, kind, subject, visibility, text],
      );
    await put('session', '', 'members', 'The party rang the bell.');
    await put('chapter', '1', 'members', 'Chapter one.');
    await put('character', 'Mira', 'members', 'Mira kept the key.');
    await put('character', 'Ghorrim', 'dm', 'A secret about Ghorrim.');
    await put('dm-only', '', 'dm', 'The DM brief.');
    await put('notes', '', 'dm', 'The scribe notes.');
    const parts = await sources.recordingParts(ids.r2);
    expect(parts?.tales.map((t) => [t.kind, t.subject])).toEqual([
      ['session', ''],
      ['chapter', '1'],
      ['character', 'Mira'],
    ]);
    expect(parts?.dmSummary).toBe('The DM brief.');
    expect(parts?.notes).toBe('The scribe notes.');
  });

  it('ties a chat line to the session it was sent during, and leaves the rest alone', async () => {
    await db.pool.query('UPDATE recordings SET stopped_at = 1000 WHERE id = $1', [ids.r2]);
    await db.pool.query(
      `INSERT INTO chat_messages (id, campaign_id, sender_id, sender_name, text, at) VALUES ($1, $2, $3, 'Pat', 'in the game', 500)`,
      [randomUUID(), campaign, ids.pc],
    );
    const parts = await sources.campaignParts(campaign);
    const by = Object.fromEntries(parts!.chat.map((c) => [c.text, [c.recordingId, c.atMs]]));
    expect(by['in the game']).toEqual([ids.r2, 480]);
    expect(by['to the table']).toEqual([null, null]);
  });

  it('upgrades a campaign indexed before this layout once', async () => {
    await sources.setIndexState(campaign, 'snowflake-arctic-embed:xs', 256, 1);
    expect(await sources.campaignsToUpgrade()).not.toContain(campaign);
    await db.pool.query('UPDATE recall_index_state SET layout = 1 WHERE campaign_id = $1', [
      campaign,
    ]);
    expect(await sources.campaignsToUpgrade()).toContain(campaign);
    await sources.setLayout(campaign);
    expect(await sources.campaignsToUpgrade()).not.toContain(campaign);
  });

  it('reads how many people are in voice', async () => {
    await db.pool.query('UPDATE instance_runtime SET voice_users = 3 WHERE id = 1');
    expect(await sources.voiceUsers()).toBe(3);
  });
});
