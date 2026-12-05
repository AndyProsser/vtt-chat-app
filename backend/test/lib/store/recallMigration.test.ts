import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { friendlyMigrationError } from '../../../src/lib/store/migrate.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

// The Recall tables (0.8.0) exist only in Postgres; these run when TEST_DATABASE_URL is set.
const backend = await openTestBackend();
afterAll(() => backend.close());
const pg = backend.kind === 'postgres' ? describe : describe.skip;

async function seed() {
  await backend.reset();
  const q = (sql: string, args: unknown[] = []) => backend.pool!.query(sql, args);
  const ids = {
    dm: randomUUID(),
    player: randomUUID(),
    campaign: randomUUID(),
    recording: randomUUID(),
    publicTrack: randomUUID(),
    privateTrack: randomUUID(),
    tableLine: randomUUID(),
    whisper: randomUUID(),
  };
  for (const [id, email, name] of [
    [ids.dm, 'dm@example.com', 'Dee'],
    [ids.player, 'pc@example.com', 'Pat'],
  ])
    await q(
      `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at)
       VALUES ($1, $2, $3, '1', 1, 1)`,
      [id, email, name],
    );
  await q(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'Saltmarrow', 1)`, [
    ids.campaign,
  ]);
  await q(
    `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status) VALUES ($1, $2, 10, 20, 'processed')`,
    [ids.recording, ids.campaign],
  );
  for (const [id, priv] of [
    [ids.publicTrack, false],
    [ids.privateTrack, true],
  ] as const)
    await q(
      `INSERT INTO recording_tracks (id, recording_id, speaker_id, speaker_name, file_path, start_offset_ms, private)
       VALUES ($1, $2, $3, 'Pat', '/rec/a.ogg', 0, $4)`,
      [id, ids.recording, ids.player, priv],
    );
  await q(
    `INSERT INTO chat_messages (id, campaign_id, sender_id, sender_name, text, at) VALUES ($1, $2, $3, 'Pat', 'hello', 5)`,
    [ids.tableLine, ids.campaign, ids.player],
  );
  await q(
    `INSERT INTO chat_messages (id, campaign_id, sender_id, sender_name, recipient_id, text, at)
     VALUES ($1, $2, $3, 'Pat', $4, 'psst', 6)`,
    [ids.whisper, ids.campaign, ids.player, ids.dm],
  );
  return { q, ids };
}

const passage = (
  q: (sql: string, args?: unknown[]) => Promise<unknown>,
  campaign: string,
  fields: { source: string; recordingId?: string | null; sourceIds: string[] },
) =>
  q(
    `INSERT INTO recall_passages (id, campaign_id, source, recording_id, label, visibility, source_ids, text, created_at)
     VALUES ($1, $2, $3, $4, 'Session 1', 'table', $5, 'Osric, he said his name was.', 1)`,
    [randomUUID(), campaign, fields.source, fields.recordingId ?? null, fields.sourceIds],
  );

pg('Recall tables (migration 0057)', () => {
  it('stores a transcript window from public tracks', async () => {
    const { q, ids } = await seed();
    await passage(q, ids.campaign, {
      source: 'transcript',
      recordingId: ids.recording,
      sourceIds: [ids.publicTrack],
    });
    const { rows } = await q('SELECT count(*)::int AS n FROM recall_passages');
    expect(rows[0].n).toBe(1);
  });

  it('refuses a passage that includes a private track', async () => {
    const { q, ids } = await seed();
    await expect(
      passage(q, ids.campaign, {
        source: 'transcript',
        recordingId: ids.recording,
        sourceIds: [ids.publicTrack, ids.privateTrack],
      }),
    ).rejects.toThrow(/private/);
  });

  it('refuses a passage that includes a whisper', async () => {
    const { q, ids } = await seed();
    await expect(
      passage(q, ids.campaign, { source: 'chat', sourceIds: [ids.tableLine, ids.whisper] }),
    ).rejects.toThrow(/whisper/);
  });

  it('deletes a recording’s passages with the recording', async () => {
    const { q, ids } = await seed();
    await passage(q, ids.campaign, {
      source: 'transcript',
      recordingId: ids.recording,
      sourceIds: [ids.publicTrack],
    });
    await q('DELETE FROM recordings WHERE id = $1', [ids.recording]);
    const { rows } = await q('SELECT count(*)::int AS n FROM recall_passages');
    expect(rows[0].n).toBe(0);
  });

  it('keeps one recall mark per DM, item and day', async () => {
    const { q, ids } = await seed();
    const item = randomUUID();
    const mark = () =>
      q(
        `INSERT INTO recall_marks (id, campaign_id, dm_user_id, passage_id, day, opened_at)
         VALUES ($1, $2, $3, $4, '2026-12-05', 1)`,
        [randomUUID(), ids.campaign, ids.dm, item],
      );
    await mark();
    await expect(mark()).rejects.toThrow(/duplicate|unique/);
  });

  it('adds the runtime flags and the job campaign column', async () => {
    const { q } = await seed();
    const { rows } = await q(
      'SELECT recall_active_until, voice_users FROM instance_runtime WHERE id = 1',
    );
    expect(rows[0]).toEqual({ recall_active_until: 0, voice_users: 0 });
    const cols = await q(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'jobs' AND column_name = 'campaign_id'`,
    );
    expect(cols.rows).toHaveLength(1);
  });
});

describe('a missing pgvector extension', () => {
  it('becomes a plain message that says what to install', () => {
    const error = new Error(
      'extension "vector" is not available: Could not open extension control file',
    );
    expect(friendlyMigrationError('0057_recall.sql', error).message).toMatch(
      /pgvector.*postgresql-<major>-pgvector|vtt-chat-postgres/,
    );
  });

  it('explains a database user that may not create the extension (a native install, final review)', () => {
    const error = new Error('permission denied to create extension "vector"');
    expect(friendlyMigrationError('0057_recall.sql', error).message).toMatch(/pgvector/);
  });

  it('leaves any other error as it was', () => {
    const error = new Error('syntax error at or near "SELEKT"');
    expect(friendlyMigrationError('0057_recall.sql', error).message).toBe(
      'migration 0057_recall.sql failed: syntax error at or near "SELEKT"',
    );
  });
});
