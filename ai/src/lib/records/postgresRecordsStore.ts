import { randomUUID } from 'node:crypto';

import {
  DEFAULT_BARD,
  isBardId,
  normaliseAiSettings,
  type AiSettings,
  type BardId,
  type CharacterState,
  type StateHistory,
} from '@vtt-chat-app/shared';
import pg from 'pg';

import type {
  Recording,
  RecordingEvent,
  RecordingEventName,
  RecordingStatus,
  RecordingTrack,
  SearchHit,
  Segment,
  StoredSummary,
  StoredSummaryKind,
  TrackTranscript,
  JobModels,
} from '../../types/index.js';
import type { LlmUsage } from '../../consts/claude.js';
import {
  GLOSSARY_TO_MEMORY_KIND,
  MEMORY_TO_GLOSSARY_KIND,
  type MemoryEntry,
  type MemoryRelation,
  type MemorySuggestion,
  type StoredRelation,
} from '../memory.js';
import type { VocabularyTerm } from '../vocabulary.js';
import {
  RECALL_MARK_MAX_CHARS,
  RECALL_MARK_MAX_PASSAGES,
  SUMMARY_HEAD_CHARS,
  type PendingRecallMarks,
  type RecordsStore,
  type StoredNotesChunk,
} from './recordsStore.js';

type Row = Record<string, unknown>;

/** BIGINT arrives as a string by default; epoch milliseconds fit a JS number exactly. */
export function createPool(connectionString: string, extra: pg.PoolConfig = {}): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    ...extra,
    types: {
      getTypeParser: (oid, format) =>
        oid === 20 ? (v: string) => Number(v) : pg.types.getTypeParser(oid, format),
    },
  });
  // An idle connection that Postgres drops (a restart, a network blip, an idle timeout) is reported here. Without a
  // listener Node treats it as an uncaught error and the whole process exits, taking live voice and an open recording
  // with it. The pool has already discarded that connection and opens a new one for the next query.
  pool.on('error', (error) =>
    console.error(
      `[worker] database connection lost (the next query reconnects): ${error.message}`,
    ),
  );
  return pool;
}

const toRecording = (r: Row): Recording => ({
  id: r.id as string,
  campaignId: r.campaign_id as string,
  startedAt: r.started_at as number,
  stoppedAt: (r.stopped_at as number | null) ?? null,
  status: r.status as RecordingStatus,
  audioNoticeAt: (r.audio_notice_at as number | null) ?? null,
});

const toTrack = (r: Row): RecordingTrack => ({
  id: r.id as string,
  recordingId: r.recording_id as string,
  speakerId: r.speaker_id as string,
  speakerName: r.speaker_name as string,
  filePath: r.file_path as string,
  startOffsetMs: r.start_offset_ms as number,
  private: r.private as boolean,
  transcribedAt: (r.transcribed_at as number | null) ?? null,
  purgedAt: (r.purged_at as number | null) ?? null,
});

/** The records tables of `backend/migrations/`. */
/** A recording still open after this long is taken as abandoned, not live. */
const LIVE_RECORDING_MAX_MS = 12 * 3_600_000;

export class PostgresRecordsStore implements RecordsStore {
  constructor(private readonly pool: pg.Pool) {}

  async getRecording(id: string): Promise<Recording | undefined> {
    try {
      const { rows } = await this.pool.query<Row>('SELECT * FROM recordings WHERE id = $1', [id]);
      return rows[0] ? toRecording(rows[0]) : undefined;
    } catch (error) {
      // An id from a URL that is not a UUID cannot match a recording: not found, not a server error.
      if ((error as { code?: string }).code === '22P02') return undefined;
      throw error;
    }
  }

  async putRecording(r: Recording): Promise<void> {
    await this.pool.query(
      `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET campaign_id = $2, started_at = $3, stopped_at = $4, status = $5`,
      [r.id, r.campaignId, r.startedAt, r.stoppedAt, r.status],
    );
  }

  async setRecordingStatus(id: string, status: RecordingStatus): Promise<void> {
    await this.pool.query('UPDATE recordings SET status = $2 WHERE id = $1', [id, status]);
  }

  async addRecordingEvent(e: RecordingEvent): Promise<void> {
    await this.pool.query(
      'INSERT INTO recording_events (recording_id, at, event, detail) VALUES ($1, $2, $3, $4)',
      [e.recordingId, e.at, e.event, e.detail ? JSON.stringify(e.detail) : null],
    );
  }

  async listRecordingEvents(
    recordingId: string,
    only?: readonly RecordingEventName[],
  ): Promise<RecordingEvent[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT at, event, detail FROM recording_events
        WHERE recording_id = $1 AND ($2::text[] IS NULL OR event = ANY ($2::text[])) ORDER BY at, id`,
      [recordingId, only ? [...only] : null],
    );
    return rows.map((r) => ({
      recordingId,
      at: r.at as number,
      event: r.event as RecordingEventName,
      ...(r.detail ? { detail: r.detail as Record<string, unknown> } : {}),
    }));
  }

  async listTracks(recordingId: string): Promise<RecordingTrack[]> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM recording_tracks WHERE recording_id = $1 ORDER BY speaker_id, id',
      [recordingId],
    );
    return rows.map(toTrack);
  }

  async putTrack(t: RecordingTrack): Promise<void> {
    await this.pool.query(
      `INSERT INTO recording_tracks
         (id, recording_id, speaker_id, speaker_name, file_path, start_offset_ms, private, transcribed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET speaker_id = $3, speaker_name = $4, file_path = $5,
         start_offset_ms = $6, private = $7, transcribed_at = $8`,
      [
        t.id,
        t.recordingId,
        t.speakerId,
        t.speakerName,
        t.filePath,
        t.startOffsetMs,
        t.private,
        t.transcribedAt,
      ],
    );
  }

  async saveTrackTranscript(trackId: string, segments: Segment[], now: number): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM transcript_segments WHERE track_id = $1', [trackId]);
      for (const [seq, s] of segments.entries()) {
        // The trigger rejects this for a private track; the exception rolls the whole thing back.
        await client.query(
          'INSERT INTO transcript_segments (track_id, seq, start_ms, end_ms, text) VALUES ($1, $2, $3, $4, $5)',
          [trackId, seq, s.startMs, s.endMs, s.text],
        );
      }
      const marked = await client.query(
        'UPDATE recording_tracks SET transcribed_at = $2 WHERE id = $1 AND NOT private',
        [trackId, now],
      );
      if (marked.rowCount === 0) throw new Error(`track ${trackId} is private or missing`);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listTranscripts(recordingId: string): Promise<TrackTranscript[]> {
    const { rows: tracks } = await this.pool.query<Row>(
      `SELECT * FROM recording_tracks
       WHERE recording_id = $1 AND NOT private AND transcribed_at IS NOT NULL
       ORDER BY speaker_id, id`,
      [recordingId],
    );
    const out: TrackTranscript[] = [];
    for (const track of tracks.map(toTrack)) {
      const { rows } = await this.pool.query<Row>(
        'SELECT start_ms, end_ms, text FROM transcript_segments WHERE track_id = $1 ORDER BY seq',
        [track.id],
      );
      out.push({
        speaker: { id: track.speakerId, name: track.speakerName },
        startOffsetMs: track.startOffsetMs,
        segments: rows.map((r) => ({
          startMs: r.start_ms as number,
          endMs: r.end_ms as number,
          text: r.text as string,
        })),
      });
    }
    return out;
  }

  async markTrackPurged(trackId: string, at: number): Promise<void> {
    await this.pool.query('UPDATE recording_tracks SET purged_at = $2 WHERE id = $1', [
      trackId,
      at,
    ]);
  }

  async listPurgeableRecordings(stoppedBefore: number, limit: number): Promise<Recording[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT r.* FROM recordings r
        WHERE r.status = 'processed' AND r.stopped_at IS NOT NULL AND r.stopped_at < $1
          AND EXISTS (SELECT 1 FROM recording_tracks t WHERE t.recording_id = r.id AND t.purged_at IS NULL)
        ORDER BY r.stopped_at, r.id LIMIT $2`,
      [stoppedBefore, limit],
    );
    return rows.map(toRecording);
  }

  async markAudioNotice(recordingId: string, at: number): Promise<void> {
    await this.pool.query(
      'UPDATE recordings SET audio_notice_at = $2 WHERE id = $1 AND audio_notice_at IS NULL',
      [recordingId, at],
    );
  }

  async notifyAudioPurgeSoon(recordingId: string, purgeAt: number, at: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO notifications (id, user_id, campaign_id, kind, title, body, data, created_at)
       SELECT gen_random_uuid(), m.user_id, r.campaign_id, 'audio.purge', 'Session audio will be deleted',
              'The raw audio of a session is about to be deleted to free disk space. Open History to delete it now; the transcript and summaries stay.',
              jsonb_build_object('recordingId', r.id::text, 'purgeAt', $2::bigint), $3
         FROM recordings r JOIN memberships m ON m.campaign_id = r.campaign_id AND m.role = 'dm'
        WHERE r.id = $1`,
      [recordingId, purgeAt, at],
    );
  }

  async listRecordings(limit: number): Promise<Recording[]> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM recordings ORDER BY started_at DESC, id LIMIT $1',
      [limit],
    );
    return rows.map(toRecording);
  }

  async resetForReprocess(recordingId: string, options: { transcripts: boolean }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM summaries WHERE recording_id = $1', [recordingId]);
      if (options.transcripts) {
        await client.query(
          `DELETE FROM transcript_segments WHERE track_id IN
             (SELECT id FROM recording_tracks WHERE recording_id = $1)`,
          [recordingId],
        );
        await client.query(
          'UPDATE recording_tracks SET transcribed_at = NULL WHERE recording_id = $1',
          [recordingId],
        );
      }
      // A reprocess asks for the work again, often with another model or prompt, so the saved notes go too (0.8.5).
      // They exist for retries of a job that failed, which never come through here.
      await client.query('DELETE FROM notes_chunk_cache WHERE recording_id = $1', [recordingId]);
      await client.query('DELETE FROM chapter_notes_cache WHERE recording_id = $1', [recordingId]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async notifySummaryReady(recordingId: string, at: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO notifications (id, user_id, campaign_id, kind, title, body, data, created_at)
       SELECT gen_random_uuid(), m.user_id, r.campaign_id, 'summary.ready', 'Your session summary is ready', '',
              jsonb_build_object('recordingId', r.id::text), $2
         FROM recordings r JOIN memberships m ON m.campaign_id = r.campaign_id
        WHERE r.id = $1`,
      [recordingId, at],
    );
  }

  async notifyProcessingFailed(recordingId: string, at: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO notifications (id, user_id, campaign_id, kind, title, body, data, created_at)
       SELECT gen_random_uuid(), m.user_id, r.campaign_id, 'summary.failed', 'A session could not be processed',
              'Its recording is kept. The server''s operator can retry it (vtt-admin jobs); later sessions of this table wait until then.',
              jsonb_build_object('recordingId', r.id::text), $2
         FROM recordings r JOIN memberships m ON m.campaign_id = r.campaign_id AND m.role = 'dm'
        WHERE r.id = $1`,
      [recordingId, at],
    );
  }

  async listRecordingsForCampaign(campaignId: string): Promise<Recording[]> {
    try {
      const { rows } = await this.pool.query<Row>(
        'SELECT * FROM recordings WHERE campaign_id = $1 ORDER BY started_at DESC, id',
        [campaignId],
      );
      return rows.map(toRecording);
    } catch (error) {
      if ((error as { code?: string }).code === '22P02') return []; // not a UUID: no such campaign
      throw error;
    }
  }

  async characterStates(recordingId: string): Promise<StateHistory[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT c.id, c.user_id, c.name, s.phase, s.state
         FROM character_snapshots s JOIN characters c ON c.id = s.character_id
        WHERE s.recording_id = $1 ORDER BY c.name, c.id, s.taken_at`,
      [recordingId],
    );
    if (rows.length === 0) return [];
    const found = new Map<string, StateHistory>();
    for (const r of rows) {
      const id = r.id as string;
      const history = found.get(id) ?? {
        characterId: id,
        userId: r.user_id as string,
        name: r.name as string,
      };
      const state = r.state as CharacterState;
      if (r.phase === 'during') (history.during ??= []).push(state);
      else history[r.phase as 'start' | 'end'] = state;
      found.set(id, history);
    }
    const earlier = await this.pool.query<Row>(
      `SELECT DISTINCT ON (s.character_id) s.character_id, s.state
         FROM recordings now
         JOIN recordings r ON r.campaign_id = now.campaign_id AND r.started_at < now.started_at
         JOIN character_snapshots s ON s.recording_id = r.id AND s.phase = 'end'
        WHERE now.id = $1 AND s.character_id = ANY ($2::uuid[])
        ORDER BY s.character_id, r.started_at DESC`,
      [recordingId, [...found.keys()]],
    );
    for (const r of earlier.rows)
      found.get(r.character_id as string)!.previous = r.state as CharacterState;
    return [...found.values()];
  }

  async listSummaries(recordingId: string): Promise<StoredSummary[]> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM summaries WHERE recording_id = $1 ORDER BY created_at, kind',
      [recordingId],
    );
    return rows.map((r) => ({
      recordingId,
      kind: r.kind as StoredSummaryKind,
      subject: r.subject as string,
      visibility: r.visibility as StoredSummary['visibility'],
      text: r.text as string,
      modelCalls: r.model_calls as number,
      createdAt: r.created_at as number,
    }));
  }

  async listSummaryHeads(recordingIds: string[]): Promise<StoredSummary[]> {
    if (recordingIds.length === 0) return [];
    const { rows } = await this.pool.query<Row>(
      `SELECT recording_id, kind, subject, visibility, model_calls, created_at, left(ltrim(text), $2) AS text
         FROM summaries WHERE recording_id = ANY ($1::uuid[]) ORDER BY created_at, kind`,
      [recordingIds, SUMMARY_HEAD_CHARS],
    );
    return rows.map((r) => ({
      recordingId: r.recording_id as string,
      kind: r.kind as StoredSummaryKind,
      subject: r.subject as string,
      visibility: r.visibility as StoredSummary['visibility'],
      text: r.text as string,
      modelCalls: r.model_calls as number,
      createdAt: r.created_at as number,
    }));
  }

  async countTrackAudio(
    recordingIds: string[],
  ): Promise<Map<string, { tracks: number; purged: number }>> {
    if (recordingIds.length === 0) return new Map();
    const { rows } = await this.pool.query<Row>(
      `SELECT recording_id, count(*)::int AS tracks, count(*) FILTER (WHERE purged_at IS NOT NULL)::int AS purged
         FROM recording_tracks WHERE recording_id = ANY ($1::uuid[]) GROUP BY recording_id`,
      [recordingIds],
    );
    return new Map(
      rows.map((r) => [
        r.recording_id as string,
        { tracks: r.tracks as number, purged: r.purged as number },
      ]),
    );
  }

  async deleteRecording(recordingId: string): Promise<void> {
    // Tracks, segments, summaries, events and jobs go with it (ON DELETE CASCADE).
    await this.pool.query('DELETE FROM recordings WHERE id = $1', [recordingId]);
  }

  async search(
    campaignId: string,
    query: string,
    options: { includeDmOnly: boolean; includeTranscript: boolean; limit: number },
  ): Promise<SearchHit[]> {
    const opts = "'StartSel=<mark>,StopSel=</mark>,MaxWords=30,MinWords=10,MaxFragments=1'";
    const none = { rows: [] as Row[] };
    // What was said and typed is the Game Master's to search, not the players' (they have the tale).
    const transcript = !options.includeTranscript
      ? none
      : await this.pool.query<Row>(
          `SELECT r.id AS recording_id, t.speaker_name, t.start_offset_ms + s.start_ms AS at_ms,
              ts_headline('english', s.text, q, ${opts}) AS snippet, ts_rank(to_tsvector('english', s.text), q) AS rank
         FROM transcript_segments s
         JOIN recording_tracks t ON t.id = s.track_id
         JOIN recordings r ON r.id = t.recording_id,
              plainto_tsquery('english', $2) q
        WHERE r.campaign_id = $1 AND NOT t.private AND to_tsvector('english', s.text) @@ q
        ORDER BY rank DESC, r.started_at DESC LIMIT $3`,
          [campaignId, query, options.limit],
        );
    const chat = !options.includeTranscript
      ? none
      : await this.pool.query<Row>(
          `SELECT r.id AS recording_id, e.detail->>'senderName' AS speaker_name, e.at - r.started_at AS at_ms,
              ts_headline('english', e.detail->>'text', q, ${opts}) AS snippet,
              ts_rank(to_tsvector('english', e.detail->>'text'), q) AS rank
         FROM recording_events e
         JOIN recordings r ON r.id = e.recording_id,
              plainto_tsquery('english', $2) q
        WHERE r.campaign_id = $1 AND e.event = 'chat'
          AND NOT (e.detail ? 'to') AND NOT (e.detail ? 'recipientId')
          AND COALESCE(e.detail->>'kind', '') <> 'ooc'
          AND to_tsvector('english', COALESCE(e.detail->>'text', '')) @@ q
        ORDER BY rank DESC, r.started_at DESC LIMIT $3`,
          [campaignId, query, options.limit],
        );
    const summaries = await this.pool.query<Row>(
      `SELECT r.id AS recording_id, m.kind,
              ts_headline('english', m.text, q, ${opts}) AS snippet, ts_rank(to_tsvector('english', m.text), q) AS rank
         FROM summaries m
         JOIN recordings r ON r.id = m.recording_id,
              plainto_tsquery('english', $2) q
        WHERE r.campaign_id = $1 AND to_tsvector('english', m.text) @@ q
          AND ($4 OR m.visibility = 'members')
        ORDER BY rank DESC, r.started_at DESC LIMIT $3`,
      [campaignId, query, options.limit, options.includeDmOnly],
    );
    const hits: (SearchHit & { rank: number })[] = [
      ...transcript.rows.map((r) => ({
        recordingId: r.recording_id as string,
        source: 'transcript' as const,
        speakerName: r.speaker_name as string,
        atMs: r.at_ms as number,
        snippet: r.snippet as string,
        rank: Number(r.rank),
      })),
      ...chat.rows.map((r) => ({
        recordingId: r.recording_id as string,
        source: 'chat' as const,
        speakerName: (r.speaker_name as string | null) ?? 'Someone',
        atMs: Math.max(0, Number(r.at_ms)),
        snippet: r.snippet as string,
        rank: Number(r.rank),
      })),
      ...summaries.rows.map((r) => ({
        recordingId: r.recording_id as string,
        source: 'summary' as const,
        kind: r.kind as StoredSummaryKind,
        snippet: r.snippet as string,
        rank: Number(r.rank),
      })),
    ];
    return hits
      .sort((a, b) => b.rank - a.rank)
      .slice(0, options.limit)
      .map(({ rank: _rank, ...hit }) => hit);
  }

  async getSummary(
    recordingId: string,
    kind: string,
    subject: string,
  ): Promise<StoredSummary | undefined> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM summaries WHERE recording_id = $1 AND kind = $2 AND subject = $3',
      [recordingId, kind, subject],
    );
    const r = rows[0];
    return r
      ? {
          recordingId,
          kind: r.kind as StoredSummaryKind,
          subject: r.subject as string,
          visibility: r.visibility as StoredSummary['visibility'],
          text: r.text as string,
          modelCalls: r.model_calls as number,
          createdAt: r.created_at as number,
        }
      : undefined;
  }

  async putSummary(s: StoredSummary): Promise<void> {
    await this.pool.query(
      `INSERT INTO summaries (id, recording_id, kind, subject, visibility, text, model_calls, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (recording_id, kind, subject)
       DO UPDATE SET visibility = $4, text = $5, model_calls = $6, created_at = $7`,
      [s.recordingId, s.kind, s.subject, s.visibility, s.text, s.modelCalls, s.createdAt],
    );
  }

  async getChapterNotesCache(recordingId: string, subject: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<Row>(
      'SELECT text FROM chapter_notes_cache WHERE recording_id = $1 AND subject = $2',
      [recordingId, subject],
    );
    return rows[0]?.text as string | undefined;
  }

  async putChapterNotesCache(recordingId: string, subject: string, text: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO chapter_notes_cache (recording_id, subject, text, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (recording_id, subject) DO UPDATE SET text = $3, created_at = $4`,
      [recordingId, subject, text, Date.now()],
    );
  }

  async listNotesChunks(recordingId: string, unit: string): Promise<StoredNotesChunk[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT chunk_index, chunk_hash, text FROM notes_chunk_cache
       WHERE recording_id = $1 AND unit = $2 ORDER BY chunk_index`,
      [recordingId, unit],
    );
    return rows.map((r) => ({
      index: r.chunk_index as number,
      hash: r.chunk_hash as string,
      notes: r.text as string,
    }));
  }

  async putNotesChunk(recordingId: string, unit: string, chunk: StoredNotesChunk): Promise<void> {
    await this.pool.query(
      `INSERT INTO notes_chunk_cache (recording_id, unit, chunk_index, chunk_hash, text, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (recording_id, unit, chunk_index) DO UPDATE SET chunk_hash = $4, text = $5, created_at = $6`,
      [recordingId, unit, chunk.index, chunk.hash, chunk.notes, Date.now()],
    );
  }

  async deleteNotesChunks(recordingId: string): Promise<void> {
    await this.pool.query('DELETE FROM notes_chunk_cache WHERE recording_id = $1', [recordingId]);
  }

  async campaignName(campaignId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<Row>('SELECT name FROM campaigns WHERE id = $1', [
      campaignId,
    ]);
    return rows[0]?.name as string | undefined;
  }

  async campaignVocabulary(campaignId: string): Promise<VocabularyTerm[]> {
    // One round trip: each source with the rank that decides who gets into a full prompt. Glossary terms that wait
    // for approval are not used. Names the sessions taught join once confirmed (seen in two sessions, or opened in
    // Recall), after the DM's own; their aliases are nicknames, not known mis-hearings, so they are never used to correct. A title of more than five words is a sentence, not a name.
    const { rows } = await this.pool.query<Row>(
      `SELECT term, aliases, 0 AS rank FROM glossary_terms WHERE campaign_id = $1 AND status = 'approved' AND source = 'dm'
       UNION ALL SELECT term, '[]'::jsonb, 0.5 FROM glossary_terms WHERE campaign_id = $1 AND status = 'approved'
                 AND source <> 'dm' AND NOT dm_owned AND kind IN ('person', 'creature', 'place', 'group', 'item')
                 AND (times_seen >= 2 OR times_recalled >= 1)
       UNION ALL SELECT name, '[]'::jsonb, 1 FROM characters WHERE campaign_id = $1
       UNION ALL SELECT u.display_name, '[]'::jsonb, 2 FROM memberships m JOIN users u ON u.id = m.user_id
                 WHERE m.campaign_id = $1
       UNION ALL SELECT s.name, '[]'::jsonb, 3 FROM scenes s JOIN memberships m ON m.user_id = s.owner_id
                 WHERE m.campaign_id = $1 AND m.role = 'dm'
       UNION ALL SELECT title, '[]'::jsonb, 3 FROM handouts WHERE campaign_id = $1
       UNION ALL SELECT name, '[]'::jsonb, 4 FROM loot_items WHERE campaign_id = $1 AND dropped_at IS NOT NULL`,
      [campaignId],
    );
    return rows
      .map((r) => ({
        term: String(r.term).trim(),
        aliases: Array.isArray(r.aliases) ? (r.aliases as unknown[]).map(String) : [],
        rank: Number(r.rank),
      }))
      .filter((t) => t.term !== '' && t.term.split(/\s+/).length <= 5);
  }

  async campaignBard(campaignId: string): Promise<BardId> {
    const { rows } = await this.pool.query<Row>('SELECT bard FROM campaigns WHERE id = $1', [
      campaignId,
    ]);
    const bard = rows[0]?.bard;
    return isBardId(bard) ? bard : DEFAULT_BARD;
  }

  async gmNotes(campaignId: string): Promise<string> {
    const { rows } = await this.pool.query<Row>(
      'SELECT body FROM gm_notes WHERE campaign_id = $1',
      [campaignId],
    );
    return typeof rows[0]?.body === 'string' ? rows[0].body : '';
  }

  async listMemory(campaignId: string): Promise<MemoryEntry[]> {
    const { rows } = await this.pool.query<Row>(
      // Memory lives in the glossary (0.8.0): every entry of a kind memory knows, the DM's own included.
      `SELECT * FROM glossary_terms WHERE campaign_id = $1
          AND kind IN ('person', 'creature', 'place', 'group', 'quest', 'item', 'thread')
        ORDER BY times_seen DESC, lower(term)`,
      [campaignId],
    );
    return rows.map((r) => ({
      id: r.id as string,
      kind: GLOSSARY_TO_MEMORY_KIND[r.kind as string] ?? 'npc',
      name: r.term as string,
      aliases: Array.isArray(r.aliases) ? (r.aliases as unknown[]).map(String) : [],
      gist: r.gist as string,
      firstRecordingId: (r.first_recording_id as string | null) ?? null,
      firstSeen: Number(r.first_seen ?? r.created_at),
      lastSeen: Number(r.last_seen ?? r.created_at),
      timesSeen: Number(r.times_seen),
      dmOwned: r.dm_owned as boolean,
      visibility: r.visibility as 'table' | 'dm',
      timesRecalled: Number(r.times_recalled ?? 0),
      resolved: Boolean(r.resolved),
    }));
  }

  async listMemoryRelations(campaignId: string): Promise<StoredRelation[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT from_id, to_id, fact, last_recording_id IS NULL AS from_notes
         FROM glossary_relations WHERE campaign_id = $1`,
      [campaignId],
    );
    return rows.map((r) => ({
      fromId: r.from_id as string,
      toId: r.to_id as string,
      fact: r.fact as string,
      fromNotes: r.from_notes as boolean,
    }));
  }

  async forgetMemory(campaignId: string, name: string): Promise<number> {
    const { rowCount } = await this.pool.query(
      // Only what the sessions taught: the DM's own entries are theirs to delete (in the app).
      `DELETE FROM glossary_terms WHERE campaign_id = $1 AND NOT dm_owned
         AND (lower(term) = lower($2)
              OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a) = lower($2)))`,
      [campaignId, name.trim()],
    );
    return rowCount ?? 0;
  }

  async setJobModels(jobId: string, models: JobModels): Promise<void> {
    await this.pool.query('UPDATE jobs SET models = $2 WHERE id = $1', [
      jobId,
      JSON.stringify(models),
    ]);
  }

  async addJobUsage(jobId: string, usage: LlmUsage): Promise<void> {
    await this.pool.query(
      `UPDATE jobs SET usage = jsonb_build_object(
         'model', $2::text,
         'inputTokens', COALESCE((usage->>'inputTokens')::bigint, 0) + $3::bigint,
         'outputTokens', COALESCE((usage->>'outputTokens')::bigint, 0) + $4::bigint,
         'calls', COALESCE((usage->>'calls')::bigint, 0) + $5::bigint)
         || CASE WHEN $6::float8 IS NOT NULL OR usage ? 'costUsd'
              THEN jsonb_build_object('costUsd', COALESCE((usage->>'costUsd')::float8, 0) + COALESCE($6::float8, 0))
              ELSE '{}'::jsonb END
       WHERE id = $1`,
      [
        jobId,
        usage.model,
        usage.inputTokens,
        usage.outputTokens,
        usage.calls,
        usage.costUsd ?? null,
      ],
    );
  }

  async memoryApplied(recordingId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'SELECT 1 FROM campaign_memory_applied WHERE recording_id = $1',
      [recordingId],
    );
    return (rowCount ?? 0) > 0;
  }

  async saveMemory(
    campaignId: string,
    recordingId: string,
    entries: readonly MemoryEntry[],
    now: number,
    extras: {
      relations?: readonly MemoryRelation[];
      suggestions?: readonly MemorySuggestion[];
    } = {},
  ): Promise<boolean> {
    const relations = extras.relations ?? [];
    const suggestions = extras.suggestions ?? [];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const marked = await client.query(
        'INSERT INTO campaign_memory_applied (recording_id, campaign_id, applied_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [recordingId, campaignId, now],
      );
      if (marked.rowCount === 0) {
        await client.query('ROLLBACK');
        return false;
      }
      for (const e of entries) {
        // Text changes only on entries the sessions taught; a DM-owned entry gets its seen fields alone (the DM's
        // words are never changed, Andy 2026-12-05). The SQL enforces it too, whatever the caller sent.
        const seen = `last_seen = $3, times_seen = $4, last_recording_id = $5`;
        const text = `aliases = CASE WHEN dm_owned THEN aliases ELSE $6::jsonb END,
                      gist = CASE WHEN dm_owned THEN gist ELSE $7 END`;
        // What the session would have said of a DM's entry waits for the DM as a suggested update (0.8.4).
        const pending = `pending_gist = CASE WHEN dm_owned AND $8::text IS NOT NULL THEN $8 ELSE pending_gist END,
                         pending_gist_recording_id = CASE WHEN dm_owned AND $8::text IS NOT NULL THEN $5
                                                          ELSE pending_gist_recording_id END`;
        const args = [
          e.id,
          campaignId,
          e.lastSeen,
          e.timesSeen,
          recordingId,
          JSON.stringify(e.aliases),
          e.gist,
        ];
        const updated = await client.query(
          `UPDATE glossary_terms SET ${seen}, ${text}, ${pending} WHERE id = $1 AND campaign_id = $2`,
          [...args, e.proposedGist?.slice(0, 400) ?? null],
        );
        if ((updated.rowCount ?? 0) > 0) continue;
        // New to memory. A same-spelled glossary term (any case) of a kind memory skips is the one meant.
        await client.query(
          `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, gist, source,
             visibility, dm_owned, first_recording_id, last_recording_id, first_seen, last_seen, times_seen)
           VALUES ($1, $2, $8, $9, $6::jsonb, 'approved', $10, $7, 'session', 'table', FALSE, $11, $5, $10, $3, $4)
           ON CONFLICT (campaign_id, lower(term)) DO UPDATE SET last_seen = EXCLUDED.last_seen,
             times_seen = glossary_terms.times_seen + 1, last_recording_id = EXCLUDED.last_recording_id`,
          [...args, e.name, MEMORY_TO_GLOSSARY_KIND[e.kind], e.firstSeen, e.firstRecordingId],
        );
      }
      // Relations name their ends; each is found by its term or an alias, any case, within this campaign. A fact for a
      // pair already related replaces the old one.
      const idOf = `(SELECT id FROM glossary_terms WHERE campaign_id = $1 AND (lower(term) = lower($2)
          OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a) = lower($2))) LIMIT 1)`;
      for (const r of relations)
        await client.query(
          `INSERT INTO glossary_relations (id, campaign_id, from_id, to_id, fact, first_recording_id, last_recording_id)
           SELECT $4, $1, f.id, t.id, $5, $6, $6
             FROM (SELECT ${idOf} AS id) f,
                  (SELECT ${idOf.replaceAll('$2', '$3')} AS id) t
            WHERE f.id IS NOT NULL AND t.id IS NOT NULL AND f.id <> t.id
           ON CONFLICT (from_id, to_id) DO UPDATE SET fact = EXCLUDED.fact, last_recording_id = EXCLUDED.last_recording_id`,
          [campaignId, r.from, r.to, randomUUID(), r.fact, recordingId],
        );
      // A near-miss name waits for the DM; one seen before (open, dismissed or accepted) is not made again.
      for (const x of suggestions)
        await client.query(
          `INSERT INTO glossary_suggestions (id, campaign_id, entry_id, name, kind, aliases, gist, recording_id, created_at)
           SELECT $1, $2, g.id, $4, $5, $6::jsonb, $7, $8, $9 FROM glossary_terms g WHERE g.id = $3 AND g.campaign_id = $2
           ON CONFLICT DO NOTHING`,
          [
            randomUUID(),
            campaignId,
            x.entryId,
            x.name,
            MEMORY_TO_GLOSSARY_KIND[x.kind],
            JSON.stringify(x.aliases),
            x.gist,
            recordingId,
            now,
          ],
        );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async pendingRecallMarks(campaignId: string): Promise<PendingRecallMarks> {
    const { rows: marks } = await this.pool.query<{
      id: string;
      passage_id: string | null;
      entry_id: string | null;
    }>(
      'SELECT id, passage_id, entry_id FROM recall_marks WHERE campaign_id = $1 AND promoted_at IS NULL ORDER BY opened_at',
      [campaignId],
    );
    const passageIds = [...new Set(marks.flatMap((m) => (m.passage_id ? [m.passage_id] : [])))];
    const { rows: passages } =
      passageIds.length === 0
        ? { rows: [] as { id: string; label: string; text: string }[] }
        : await this.pool.query<{ id: string; label: string; text: string }>(
            `SELECT p.id, p.label, left(p.text, $3) AS text FROM recall_passages p
              WHERE p.campaign_id = $1 AND p.id = ANY ($2::uuid[]) AND p.visibility = 'table'
                AND NOT EXISTS (SELECT 1 FROM glossary_evidence e WHERE e.passage_id = p.id)
              ORDER BY p.created_at DESC LIMIT $4`,
            [campaignId, passageIds, RECALL_MARK_MAX_CHARS, RECALL_MARK_MAX_PASSAGES],
          );
    return {
      markIds: marks.map((m) => m.id),
      entryIds: [...new Set(marks.flatMap((m) => (m.entry_id ? [m.entry_id] : [])))],
      passages,
    };
  }

  async promoteRecallMarks(markIds: readonly string[], now: number): Promise<void> {
    if (markIds.length === 0) return;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ entry_id: string | null }>(
        'UPDATE recall_marks SET promoted_at = $2 WHERE id = ANY ($1::uuid[]) AND promoted_at IS NULL RETURNING entry_id',
        [markIds, now],
      );
      const counts = new Map<string, number>();
      for (const r of rows)
        if (r.entry_id) counts.set(r.entry_id, (counts.get(r.entry_id) ?? 0) + 1);
      for (const [entryId, n] of counts)
        await client.query(
          'UPDATE glossary_terms SET times_recalled = times_recalled + $2 WHERE id = $1',
          [entryId, n],
        );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async campaignDm(campaignId: string): Promise<{ id: string; name: string } | undefined> {
    const { rows } = await this.pool.query<Row>(
      `SELECT u.id, u.display_name FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.campaign_id = $1 AND m.role = 'dm' LIMIT 1`,
      [campaignId],
    );
    const row = rows[0];
    if (!row) return undefined;
    return { id: row.id as string, name: (row.display_name as string | null) ?? '' };
  }

  async playerIds(campaignId: string): Promise<string[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT user_id FROM memberships WHERE campaign_id = $1 AND role = 'player'`,
      [campaignId],
    );
    return rows.map((r) => r.user_id as string);
  }

  async getAiSettings(): Promise<AiSettings> {
    const { rows } = await this.pool.query<Row>('SELECT ai FROM instance_settings WHERE id = 1');
    return normaliseAiSettings(rows[0]?.ai);
  }

  async recallActiveUntil(): Promise<number> {
    const { rows } = await this.pool.query<Row>(
      'SELECT recall_active_until FROM instance_runtime WHERE id = 1',
    );
    return Number(rows[0]?.recall_active_until ?? 0);
  }

  async anyRecordingLive(now: number): Promise<boolean> {
    const { rows } = await this.pool.query(
      `SELECT 1 FROM recordings WHERE status = 'recording' AND stopped_at IS NULL AND started_at > $1 LIMIT 1`,
      [now - LIVE_RECORDING_MAX_MS],
    );
    return rows.length > 0;
  }

  async onlineUserCount(): Promise<number> {
    const { rows } = await this.pool.query(
      'SELECT online_users FROM instance_runtime WHERE id = 1',
    );
    return (rows[0]?.online_users as number | undefined) ?? 0;
  }
}
