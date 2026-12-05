import type { GlossaryKind } from '@vtt-chat-app/shared';
import type pg from 'pg';

/**
 * What Recall's service reads and writes besides the passages (0.8.0): the campaign's sessions in order, whether the
 * campaign is indexed with the current model, the glossary entries behind Recall's cards, the DM's marks, and the
 * "a DM is searching" flag the worker gives way to. Postgres is the real one; the in-memory one backs tests.
 */
export interface RecallRecording {
  id: string;
  startedAt: number;
  status: string;
}

export interface RecallEntryRow {
  id: string;
  campaignId: string;
  kind: GlossaryKind;
  name: string;
  gist: string;
  aliases: string[];
  embedding: number[] | null;
}

export interface RecallMark {
  campaignId: string;
  dmUserId: string;
  passageId?: string;
  entryId?: string;
  /** YYYY-MM-DD: one mark per DM, item and day. */
  day: string;
  openedAt: number;
  recordingId: string | null;
}

export interface RecallStore {
  /** The campaign's sessions, oldest first. */
  recordings(campaignId: string): Promise<RecallRecording[]>;
  /** The model the campaign was last fully indexed with, if it ever was. */
  indexedModel(campaignId: string): Promise<string | undefined>;
  /** An `index-passages` job for the campaign (or one of its sessions) is queued or running. */
  indexJobActive(campaignId: string): Promise<boolean>;
  /** Entries whose name or alias matches the query, then the nearest by meaning (similarity ≥ 0.5). */
  searchEntries(
    campaignId: string,
    q: string,
    vector: number[] | null,
    limit: number,
  ): Promise<RecallEntryRow[]>;
  entryInCampaign(campaignId: string, entryId: string): Promise<boolean>;
  /** Ignores a repeat of the same DM, item and day. */
  addMark(mark: RecallMark): Promise<void>;
  /** Until when the worker's local AI gives way (never moved earlier). */
  setActiveUntil(at: number): Promise<void>;
}

/** An entry found only by meaning must be at least this close, or every search would show the nearest stranger. */
export const ENTRY_MIN_SIMILARITY = 0.5;

const nameMatches = (q: string, names: string[]): boolean => {
  const query = q.toLowerCase();
  return names.some((n) => {
    const name = n.toLowerCase();
    return name.includes(query) || (name.length >= 3 && query.includes(name));
  });
};

/** In memory, for tests. */
export class MemoryRecallStore implements RecallStore {
  /** Each campaign's sessions (test-facing). */
  readonly byCampaign = new Map<string, RecallRecording[]>();
  readonly indexed = new Map<string, string>();
  /** Campaigns with an index job pending (test-facing). */
  readonly indexJobs = new Set<string>();
  readonly entries: RecallEntryRow[] = [];
  readonly marks: RecallMark[] = [];
  activeUntil = 0;

  recordings = async (campaignId: string) =>
    [...(this.byCampaign.get(campaignId) ?? [])].sort((a, b) => a.startedAt - b.startedAt);

  indexedModel = async (campaignId: string) => this.indexed.get(campaignId);
  indexJobActive = async (campaignId: string) => this.indexJobs.has(campaignId);

  searchEntries = async (campaignId: string, q: string, vector: number[] | null, limit: number) => {
    const mine = this.entries.filter((e) => e.campaignId === campaignId);
    const byName = mine.filter((e) => nameMatches(q, [e.name, ...e.aliases]));
    const byMeaning = vector
      ? mine
          .filter((e) => e.embedding !== null && !byName.includes(e))
          .map((e) => ({ e, s: e.embedding!.reduce((sum, x, i) => sum + x * vector[i]!, 0) }))
          .filter((x) => x.s >= ENTRY_MIN_SIMILARITY)
          .sort((a, b) => b.s - a.s)
          .map((x) => x.e)
      : [];
    return [...byName, ...byMeaning].slice(0, limit);
  };

  entryInCampaign = async (campaignId: string, entryId: string) =>
    this.entries.some((e) => e.id === entryId && e.campaignId === campaignId);

  addMark = async (mark: RecallMark) => {
    const item = mark.passageId ?? mark.entryId;
    const dup = this.marks.some(
      (m) =>
        m.dmUserId === mark.dmUserId && (m.passageId ?? m.entryId) === item && m.day === mark.day,
    );
    if (!dup) this.marks.push(mark);
  };

  setActiveUntil = async (at: number) => {
    this.activeUntil = Math.max(this.activeUntil, at);
  };
}

const vec = (v: number[]): string => `[${v.join(',')}]`;
const BAD_UUID = '22P02';

export class PostgresRecallStore implements RecallStore {
  constructor(private readonly pool: pg.Pool) {}

  async recordings(campaignId: string): Promise<RecallRecording[]> {
    const { rows } = await this.pool.query<{ id: string; started_at: string; status: string }>(
      'SELECT id, started_at, status FROM recordings WHERE campaign_id = $1 ORDER BY started_at, id',
      [campaignId],
    );
    return rows.map((r) => ({ id: r.id, startedAt: Number(r.started_at), status: r.status }));
  }

  async indexedModel(campaignId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ model: string }>(
      'SELECT model FROM recall_index_state WHERE campaign_id = $1',
      [campaignId],
    );
    return rows[0]?.model;
  }

  async indexJobActive(campaignId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `SELECT 1 FROM jobs WHERE kind = 'index-passages' AND state IN ('queued', 'running')
          AND (campaign_id = $1 OR recording_id IN (SELECT id FROM recordings WHERE campaign_id = $1)) LIMIT 1`,
      [campaignId],
    );
    return (rowCount ?? 0) > 0;
  }

  async searchEntries(campaignId: string, q: string, vector: number[] | null, limit: number) {
    type Row = { id: string; kind: GlossaryKind; term: string; gist: string; aliases: string[] };
    const map = (r: Row): RecallEntryRow => ({
      id: r.id,
      campaignId,
      kind: r.kind,
      name: r.term,
      gist: r.gist,
      aliases: Array.isArray(r.aliases) ? r.aliases : [],
      embedding: null,
    });
    const named = (
      await this.pool.query<Row>(
        `SELECT id, kind, term, gist, aliases FROM glossary_terms g
          WHERE campaign_id = $1 AND EXISTS (
            SELECT 1 FROM unnest(ARRAY[g.term] || ARRAY(SELECT jsonb_array_elements_text(g.aliases))) AS n
             WHERE position(lower($2) IN lower(n)) > 0 OR (length(n) >= 3 AND position(lower(n) IN lower($2)) > 0))
          ORDER BY times_seen DESC, lower(term) LIMIT $3`,
        [campaignId, q, limit],
      )
    ).rows.map(map);
    if (!vector || named.length >= limit) return named.slice(0, limit);
    const near = (
      await this.pool.query<Row>(
        `SELECT id, kind, term, gist, aliases FROM glossary_terms
          WHERE campaign_id = $1 AND embedding IS NOT NULL AND NOT (id = ANY ($4::uuid[]))
            AND 1 - (embedding OPERATOR(public.<=>) $2::public.vector) >= $5
          ORDER BY embedding OPERATOR(public.<=>) $2::public.vector LIMIT $3`,
        [campaignId, vec(vector), limit, named.map((n) => n.id), ENTRY_MIN_SIMILARITY],
      )
    ).rows.map(map);
    return [...named, ...near].slice(0, limit);
  }

  async entryInCampaign(campaignId: string, entryId: string): Promise<boolean> {
    try {
      const { rowCount } = await this.pool.query(
        'SELECT 1 FROM glossary_terms WHERE id = $1 AND campaign_id = $2',
        [entryId, campaignId],
      );
      return (rowCount ?? 0) > 0;
    } catch (error) {
      if ((error as { code?: string }).code === BAD_UUID) return false;
      throw error;
    }
  }

  async addMark(m: RecallMark): Promise<void> {
    await this.pool.query(
      `INSERT INTO recall_marks (id, campaign_id, dm_user_id, passage_id, entry_id, day, opened_at, recording_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
      [
        m.campaignId,
        m.dmUserId,
        m.passageId ?? null,
        m.entryId ?? null,
        m.day,
        m.openedAt,
        m.recordingId,
      ],
    );
  }

  async setActiveUntil(at: number): Promise<void> {
    await this.pool.query(
      'UPDATE instance_runtime SET recall_active_until = GREATEST(recall_active_until, $1) WHERE id = 1',
      [at],
    );
  }
}
