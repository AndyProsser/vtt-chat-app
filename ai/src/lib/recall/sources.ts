import type pg from 'pg';

import type { ChatLine, TranscriptLine } from './chunk.js';
import { termText, type TalePart } from './drafts.js';

/**
 * What the indexer reads (0.8.0, Recall). Privacy lives in the queries: transcript lines only from non-private tracks,
 * chat only where nobody is a recipient (whispers never), and the database refuses either as a passage anyway.
 */
export interface RecordingParts {
  campaignId: string;
  /** The recording itself. */
  recordingId: string;
  /** The session's 1-based place in its campaign, by when it started. */
  number: number;
  lines: TranscriptLine[];
  /** The scribe's notes (Markdown), and the DM-only brief, when the job has written them. */
  notes: string | null;
  dmSummary: string | null;
  /** The tales members read (session, chapter and character summaries): searchable by everyone in the campaign. */
  tales: TalePart[];
}

export interface HandoutPart {
  id: string;
  title: string;
  body: string | null;
  tags: string[];
  /** Shared with the whole party: its passages are the table's; otherwise the DM's alone. */
  toParty: boolean;
  pdfMediaIds: string[];
}

export interface CampaignParts {
  dmNotes: string;
  dmNoteFileIds: string[];
  handouts: HandoutPart[];
  /** Lore Import's sources that have text (0.9.1). */
  lore?: { id: string; title: string; text: string }[];
  chat: ChatLine[];
  recordingIds: string[];
  /** Glossary entries to embed for Recall's cards: id and "name; aliases; gist". */
  terms: { id: string; text: string }[];
}

export interface RecallSources {
  recordingParts(recordingId: string): Promise<RecordingParts | undefined>;
  campaignParts(campaignId: string): Promise<CampaignParts | undefined>;
  setTermEmbeddings(rows: { id: string; embedding: number[] }[]): Promise<void>;
  setIndexState(campaignId: string, model: string, dimensions: number, at: number): Promise<void>;
  /** Campaigns never indexed, or indexed with another model or size: each needs a whole-campaign job. */
  campaignsToIndex(
    model: string,
    dimensions: number,
    options?: { neverOnly?: boolean },
  ): Promise<string[]>;
  /** Campaigns indexed before the 0.8.2 layout (no tales, chat not tied to its session): each needs `index-tales`. */
  campaignsToUpgrade(): Promise<string[]>;
  /** Marks a campaign as indexed in the current layout. */
  setLayout(campaignId: string): Promise<void>;
  /** The recording a moment fell in, if any, and when it started (a chat line sent during a session knows its session). */
  recordingAt(
    campaignId: string,
    at: number,
  ): Promise<{ id: string; startedAt: number } | undefined>;
  /** People in a voice room right now (the backend's mirror): heavy local work waits while it is above 0. */
  voiceUsers(): Promise<number>;
}

const vec = (v: number[]): string => `[${v.join(',')}]`;

export class PostgresRecallSources implements RecallSources {
  constructor(private readonly pool: pg.Pool) {}

  async recordingParts(recordingId: string): Promise<RecordingParts | undefined> {
    const { rows } = await this.pool.query<{ campaign_id: string; number: string }>(
      `SELECT r.campaign_id, (SELECT count(*) FROM recordings o
                               WHERE o.campaign_id = r.campaign_id AND o.started_at <= r.started_at) AS number
         FROM recordings r WHERE r.id = $1`,
      [recordingId],
    );
    if (!rows[0]) return undefined;
    const lines = await this.pool.query<{
      track_id: string;
      speaker: string;
      start: string;
      text: string;
    }>(
      `SELECT t.id AS track_id, t.speaker_name AS speaker, t.start_offset_ms + s.start_ms AS start, s.text
         FROM transcript_segments s JOIN recording_tracks t ON t.id = s.track_id
        WHERE t.recording_id = $1 AND NOT t.private`,
      [recordingId],
    );
    const summary = async (kind: string) =>
      (
        await this.pool.query<{ text: string }>(
          `SELECT text FROM summaries WHERE recording_id = $1 AND kind = $2 AND subject = ''`,
          [recordingId, kind],
        )
      ).rows[0]?.text ?? null;
    return {
      campaignId: rows[0].campaign_id,
      recordingId,
      number: Number(rows[0].number),
      lines: lines.rows.map((l) => ({
        trackId: l.track_id,
        speaker: l.speaker,
        startMs: Number(l.start),
        text: l.text,
      })),
      notes: await summary('notes'),
      dmSummary: await summary('dm-only'),
      tales: (
        await this.pool.query<{ kind: TalePart['kind']; subject: string; text: string }>(
          // Only what members may read: the check is in the query as well as in the passage table.
          `SELECT kind, subject, text FROM summaries
            WHERE recording_id = $1 AND kind IN ('session', 'chapter', 'character') AND visibility = 'members'
            ORDER BY CASE kind WHEN 'session' THEN 0 WHEN 'chapter' THEN 1 ELSE 2 END, subject`,
          [recordingId],
        )
      ).rows,
    };
  }

  async campaignParts(campaignId: string): Promise<CampaignParts | undefined> {
    const exists = await this.pool.query('SELECT 1 FROM campaigns WHERE id = $1', [campaignId]);
    if (exists.rowCount === 0) return undefined;
    const q = async <T extends pg.QueryResultRow>(sql: string) =>
      (await this.pool.query<T>(sql, [campaignId])).rows;
    const notes = await q<{ body: string }>('SELECT body FROM gm_notes WHERE campaign_id = $1');
    const noteFiles = await q<{ media_id: string }>(
      `SELECT f.media_id FROM gm_note_files f JOIN media_files m ON m.id = f.media_id
        WHERE f.campaign_id = $1 AND m.kind = 'pdf'`,
    );
    const handouts = await q<{
      id: string;
      title: string;
      body: string | null;
      tags: string[];
      visibility: string;
    }>('SELECT id, title, body, tags, visibility FROM handouts WHERE campaign_id = $1');
    const handoutPdfs = await q<{ handout_id: string; media_id: string }>(
      `SELECT hf.handout_id, hf.media_id FROM handout_files hf
         JOIN handouts h ON h.id = hf.handout_id JOIN media_files m ON m.id = hf.media_id
        WHERE h.campaign_id = $1 AND m.kind = 'pdf'`,
    );
    const chat = await q<{
      id: string;
      at: string;
      name: string;
      text: string;
      recording_id: string | null;
      at_ms: string | null;
    }>(
      `SELECT m.id, m.at, coalesce(m.speaker, m.sender_name) AS name, m.text, r.id AS recording_id,
              m.at - r.started_at AS at_ms
         FROM chat_messages m
         LEFT JOIN LATERAL (
           SELECT id, started_at FROM recordings o
            WHERE o.campaign_id = m.campaign_id AND m.at >= o.started_at
              AND (o.stopped_at IS NULL OR m.at <= o.stopped_at)
            ORDER BY o.started_at DESC LIMIT 1) r ON true
        WHERE m.campaign_id = $1 AND m.recipient_id IS NULL AND m.kind <> 'notice' ORDER BY m.at`,
    );
    const recordings = await q<{ id: string }>(
      `SELECT id FROM recordings WHERE campaign_id = $1 AND status = 'processed' ORDER BY started_at`,
    );
    const terms = await q<{ id: string; term: string; aliases: string[]; gist: string }>(
      'SELECT id, term, aliases, gist FROM glossary_terms WHERE campaign_id = $1',
    );
    const lore = await q<{ id: string; title: string; text: string }>(
      `SELECT id, title, text FROM lore_sources
        WHERE campaign_id = $1 AND status = 'ready' AND text IS NOT NULL ORDER BY created_at`,
    );
    return {
      lore,
      dmNotes: notes[0]?.body ?? '',
      dmNoteFileIds: noteFiles.map((f) => f.media_id),
      handouts: handouts.map((h) => ({
        id: h.id,
        title: h.title,
        body: h.body,
        tags: h.tags,
        toParty: h.visibility === 'all',
        pdfMediaIds: handoutPdfs.filter((f) => f.handout_id === h.id).map((f) => f.media_id),
      })),
      chat: chat.map((m) => ({
        id: m.id,
        at: Number(m.at),
        name: m.name,
        text: m.text,
        recordingId: m.recording_id,
        atMs: m.at_ms === null ? null : Number(m.at_ms),
      })),
      recordingIds: recordings.map((r) => r.id),
      terms: terms.map((t) => ({
        id: t.id,
        text: termText({
          term: t.term,
          aliases: Array.isArray(t.aliases) ? t.aliases : [],
          gist: t.gist,
        }),
      })),
    };
  }

  async setTermEmbeddings(rows: { id: string; embedding: number[] }[]): Promise<void> {
    for (const r of rows)
      await this.pool.query(
        'UPDATE glossary_terms SET embedding = $2::public.vector WHERE id = $1',
        [r.id, vec(r.embedding)],
      );
  }

  async setIndexState(campaignId: string, model: string, dimensions: number, at: number) {
    await this.pool.query(
      `INSERT INTO recall_index_state (campaign_id, model, dimensions, indexed_at, layout) VALUES ($1, $2, $3, $4, 2)
       ON CONFLICT (campaign_id) DO UPDATE SET model = $2, dimensions = $3, indexed_at = $4, layout = 2`,
      [campaignId, model, dimensions, at],
    );
  }

  async campaignsToIndex(
    model: string,
    dimensions: number,
    options: { neverOnly?: boolean } = {},
  ): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT c.id FROM campaigns c LEFT JOIN recall_index_state s ON s.campaign_id = c.id
        WHERE s.campaign_id IS NULL OR (NOT $3 AND (s.model <> $1 OR s.dimensions <> $2))`,
      [model, dimensions, options.neverOnly ?? false],
    );
    return rows.map((r) => r.id);
  }

  async campaignsToUpgrade(): Promise<string[]> {
    const { rows } = await this.pool.query<{ campaign_id: string }>(
      'SELECT campaign_id FROM recall_index_state WHERE layout < 2',
    );
    return rows.map((r) => r.campaign_id);
  }

  async setLayout(campaignId: string): Promise<void> {
    await this.pool.query('UPDATE recall_index_state SET layout = 2 WHERE campaign_id = $1', [
      campaignId,
    ]);
  }

  async recordingAt(campaignId: string, at: number) {
    const { rows } = await this.pool.query<{ id: string; started_at: string }>(
      `SELECT id, started_at FROM recordings
        WHERE campaign_id = $1 AND $2 >= started_at AND (stopped_at IS NULL OR $2 <= stopped_at)
        ORDER BY started_at DESC LIMIT 1`,
      [campaignId, at],
    );
    return rows[0] ? { id: rows[0].id, startedAt: Number(rows[0].started_at) } : undefined;
  }

  async voiceUsers(): Promise<number> {
    const { rows } = await this.pool.query<{ voice_users: number }>(
      'SELECT voice_users FROM instance_runtime WHERE id = 1',
    );
    return rows[0]?.voice_users ?? 0;
  }
}

/** In memory, for tests. */
export class MemoryRecallSources implements RecallSources {
  readonly recordings = new Map<string, RecordingParts>();
  readonly campaigns = new Map<string, CampaignParts>();
  readonly termEmbeddings = new Map<string, number[]>();
  readonly states = new Map<string, { model: string; dimensions: number }>();
  /** How many people are in voice (test-facing). */
  voice = 0;
  voiceUsers = async () => this.voice;

  recordingParts = async (id: string) => this.recordings.get(id);
  campaignParts = async (id: string) => this.campaigns.get(id);
  setTermEmbeddings = async (rows: { id: string; embedding: number[] }[]) => {
    for (const r of rows) this.termEmbeddings.set(r.id, r.embedding);
  };
  setIndexState = async (campaignId: string, model: string, dimensions: number) => {
    this.states.set(campaignId, { model, dimensions });
  };
  readonly upgraded = new Set<string>();
  /** Campaigns the test marks as indexed before the layout (test-facing). */
  readonly legacy = new Set<string>();
  campaignsToUpgrade = async () => [...this.legacy].filter((c) => !this.upgraded.has(c));
  setLayout = async (campaignId: string) => {
    this.upgraded.add(campaignId);
  };
  /** A recording window per campaign (test-facing). */
  readonly windows: {
    campaignId: string;
    id: string;
    startedAt: number;
    stoppedAt: number | null;
  }[] = [];
  recordingAt = async (campaignId: string, at: number) => {
    const w = this.windows.find(
      (x) =>
        x.campaignId === campaignId &&
        at >= x.startedAt &&
        (x.stoppedAt === null || at <= x.stoppedAt),
    );
    return w ? { id: w.id, startedAt: w.startedAt } : undefined;
  };
  campaignsToIndex = async (
    model: string,
    dimensions: number,
    options: { neverOnly?: boolean } = {},
  ) =>
    [...this.campaigns.keys()].filter((c) => {
      const s = this.states.get(c);
      return !s || (!options.neverOnly && (s.model !== model || s.dimensions !== dimensions));
    });
}
