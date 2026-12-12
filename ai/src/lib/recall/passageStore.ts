import { createHash } from 'node:crypto';

import type pg from 'pg';

/**
 * Recall's passages (0.8.0, `recall_passages`): what the DM searches. Postgres is the real store (pgvector + full-text);
 * the in-memory one backs unit tests with naive but similar ranking. Search here returns two ranked id lists, merged
 * by the caller (`search.ts`); full-text uses only the query's rare words (spike, 2026-12-04).
 */
export type PassageSource =
  'transcript' | 'notes' | 'dm-summary' | 'dm-notes' | 'handout' | 'lore' | 'chat' | 'tale';

/** Who may find and read a passage in a search: the DM alone, or every member of the campaign. */
export type Audience = 'dm' | 'members';
/** The sources a member may ever read (the database checks it too). */
export const MEMBER_SOURCES: readonly PassageSource[] = ['tale', 'handout'];

export interface PassageInput {
  campaignId: string;
  source: PassageSource;
  recordingId: string | null;
  atMs: number | null;
  ref: string | null;
  /** A PDF passage: the PDF's media file and its 1-based page. Absent or null for every other passage. */
  mediaId?: string | null;
  page?: number | null;
  label: string;
  visibility: 'table' | 'dm';
  audience: Audience;
  /** Track ids of a transcript window, message ids of a chat passage: checked by the privacy trigger. */
  sourceIds: string[];
  text: string;
  embedding: number[] | null;
  model: string | null;
}

export interface Passage {
  id: string;
  campaignId: string;
  source: PassageSource;
  recordingId: string | null;
  atMs: number | null;
  ref: string | null;
  mediaId: string | null;
  page: number | null;
  label: string;
  visibility: 'table' | 'dm';
  audience: Audience;
  text: string;
  /** With a query: the text around the matched words, each wrapped in `<mark>`, as History search's snippets are. */
  snippet?: string;
}

export interface PassageScope {
  source: PassageSource;
  recordingId?: string;
  ref?: string;
}

export interface PassageStore {
  /** Deletes the scope's passages and inserts these, in one transaction. */
  replace(campaignId: string, scope: PassageScope, passages: PassageInput[]): Promise<void>;
  /** Recounts the campaign's word document-frequencies (what makes a word "rare"). */
  refreshLexemes(campaignId: string): Promise<void>;
  /** Ranked ids by meaning (`vector`, only vectors from `model`) and by words (`text`: rare ones, else all). */
  hybrid(
    campaignId: string,
    q: string,
    vector: number[] | null,
    model: string,
    filter: { recordingIds?: string[]; audience?: 'members' },
    pool?: number,
  ): Promise<{ vector: string[]; text: string[] }>;
  /** The passages, in the order asked; with `q`, each carries a snippet. */
  get(ids: string[], q?: string): Promise<Passage[]>;
  /** A passage and the text of up to two passages either side of it in the same source. */
  context(id: string): Promise<{ passage: Passage; before: string[]; after: string[] } | undefined>;
  missingEmbeddings(campaignId: string, limit: number): Promise<{ id: string; text: string }[]>;
  /**
   * The vectors already stored in this scope by this model, by passage text: a re-index reuses them and embeds only
   * new or changed text (second review, 2026-12-12: every notes edit re-embedded every PDF of the campaign).
   */
  knownEmbeddings(
    campaignId: string,
    scope: PassageScope,
    model: string,
  ): Promise<Map<string, number[]>>;
  setEmbeddings(rows: { id: string; embedding: number[]; model: string }[]): Promise<void>;
}

export const DEFAULT_POOL = 40;
const NEIGHBOURS = 2;
/** A word is rare in at most this many passages, or 2% of them, whichever is more. */
const RARE_MIN_DOCS = 5;
const RARE_FRACTION = 0.02;

/**
 * A passage's id, made from what it is rather than at random, so writing the same passage again (DM Notes saved
 * unchanged, a session indexed twice) gives it the same id and whatever points at it (memory evidence, a Recall mark)
 * keeps pointing. `ordinal` tells apart identical passages written together.
 */
export function passageId(p: PassageInput, ordinal: number): string {
  const h = createHash('sha256')
    .update(
      [
        p.campaignId,
        p.source,
        p.recordingId ?? '',
        p.ref ?? '',
        p.atMs ?? '',
        p.page ?? '',
        ordinal,
        p.text,
      ].join('\u0000'),
    )
    .digest();
  h[6] = (h[6]! & 0x0f) | 0x50; // version 5 (name-based), so it reads as a UUID
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** The ids for a batch: the nth copy of identical passages counts up. */
function passageIds(passages: PassageInput[]): string[] {
  const seen = new Map<string, number>();
  return passages.map((p) => {
    const key = passageId(p, 0);
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n === 0 ? key : passageId(p, n);
  });
}

const inScope = (p: PassageInput & { id: string }, campaignId: string, scope: PassageScope) =>
  p.campaignId === campaignId &&
  p.source === scope.source &&
  (scope.recordingId === undefined || p.recordingId === scope.recordingId) &&
  (scope.ref === undefined || p.ref === scope.ref);

/** Every passage must sit inside the scope it replaces, so a caller can never write rows a later replace would not
 *  delete, nor put one campaign's text into another's index (security review, 2026-12-05). */
function assertInScope(campaignId: string, scope: PassageScope, passages: PassageInput[]): void {
  for (const p of passages)
    if (p.audience === 'members' && !MEMBER_SOURCES.includes(p.source))
      throw new Error(`a ${p.source} passage may never be readable by members`);
  for (const p of passages)
    if (
      p.campaignId !== campaignId ||
      p.source !== scope.source ||
      (scope.recordingId !== undefined && p.recordingId !== scope.recordingId) ||
      (scope.ref !== undefined && p.ref !== scope.ref)
    )
      throw new Error(
        `a ${p.source} passage for campaign ${p.campaignId} is outside the scope it replaces (${campaignId}, ${scope.source})`,
      );
}

const STOP = new Set(
  'a an and are as at be but by for from had has have he her his i in is it its of on or she so that the their them they this to was were what when where which who will with you'.split(
    ' ',
  ),
);
const words = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w));

const cosine = (a: number[], b: number[]): number => {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return dot; // both are unit vectors
};

const toPassage = (p: PassageInput & { id: string }): Passage => ({
  id: p.id,
  campaignId: p.campaignId,
  source: p.source,
  recordingId: p.recordingId,
  atMs: p.atMs,
  ref: p.ref,
  mediaId: p.mediaId ?? null,
  page: p.page ?? null,
  label: p.label,
  visibility: p.visibility,
  audience: p.audience,
  text: p.text,
});

const siblingsOf = <
  T extends { source: string; recordingId: string | null; ref: string | null; atMs: number | null },
>(
  all: T[],
  p: T,
) =>
  all.filter(
    (o) =>
      o.source === p.source &&
      o.recordingId === p.recordingId &&
      (p.atMs !== null || o.ref === p.ref),
  );

/** In memory, for tests: naive word matching and JS cosine, with the same rare-word rule. */
export class MemoryPassageStore implements PassageStore {
  private rows: (PassageInput & { id: string; seq: number })[] = [];
  private lexemes = new Map<string, { counts: Map<string, number>; total: number }>();
  private seq = 0;

  async replace(campaignId: string, scope: PassageScope, passages: PassageInput[]): Promise<void> {
    assertInScope(campaignId, scope, passages);
    this.rows = this.rows.filter((p) => !inScope(p, campaignId, scope));
    const ids = passageIds(passages);
    passages.forEach((p, i) => this.rows.push({ ...p, id: ids[i]!, seq: this.seq++ }));
  }

  async refreshLexemes(campaignId: string): Promise<void> {
    const mine = this.rows.filter((p) => p.campaignId === campaignId);
    const counts = new Map<string, number>();
    for (const p of mine)
      for (const w of new Set(words(p.text))) counts.set(w, (counts.get(w) ?? 0) + 1);
    this.lexemes.set(campaignId, { counts, total: mine.length });
  }

  async hybrid(
    campaignId: string,
    q: string,
    vector: number[] | null,
    model: string,
    filter: { recordingIds?: string[]; audience?: 'members' },
    pool = DEFAULT_POOL,
  ) {
    const rows = this.rows.filter(
      (p) =>
        p.campaignId === campaignId &&
        (filter.audience === undefined || p.audience === filter.audience) &&
        (filter.recordingIds === undefined ||
          p.recordingId === null ||
          filter.recordingIds.includes(p.recordingId)),
    );
    const vectorIds = vector
      ? rows
          .filter((p) => p.embedding !== null && p.model === model)
          .map((p) => ({ id: p.id, d: cosine(p.embedding!, vector) }))
          .sort((a, b) => b.d - a.d)
          .slice(0, pool)
          .map((x) => x.id)
      : [];
    const lex = this.lexemes.get(campaignId);
    const limit = lex ? Math.max(RARE_MIN_DOCS, RARE_FRACTION * lex.total) : Infinity;
    const asked = [...new Set(words(q))];
    // Rare (or not counted yet) words, any of them; else every word, all of them (as the SQL does).
    const rare = asked.filter((w) => (lex?.counts.get(w) ?? 0) <= limit);
    const score = (text: string[]) =>
      rare.length > 0
        ? text.filter((w) => rare.includes(w)).length
        : asked.length > 0 && asked.every((w) => text.includes(w))
          ? asked.length
          : 0;
    const textIds = rows
      .map((p) => ({ id: p.id, n: score(words(p.text)) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, pool)
      .map((x) => x.id);
    return { vector: vectorIds, text: textIds };
  }

  async get(ids: string[], q?: string): Promise<Passage[]> {
    const marks = q ? new Set(words(q)) : undefined;
    return ids.flatMap((id) => {
      const p = this.rows.find((r) => r.id === id);
      if (!p) return [];
      const out = toPassage(p);
      if (marks)
        out.snippet = p.text.replace(/[\p{L}\p{N}]+/gu, (w) =>
          marks.has(w.toLowerCase()) ? `<mark>${w}</mark>` : w,
        );
      return [out];
    });
  }

  async context(id: string) {
    const p = this.rows.find((r) => r.id === id);
    if (!p) return undefined;
    const sibs = siblingsOf(
      this.rows.filter((o) => o.campaignId === p.campaignId),
      p,
    ).sort((a, b) => (a.atMs ?? 0) - (b.atMs ?? 0) || a.seq - b.seq);
    const i = sibs.indexOf(p);
    return {
      passage: toPassage(p),
      before: sibs.slice(Math.max(0, i - NEIGHBOURS), i).map((s) => s.text),
      after: sibs.slice(i + 1, i + 1 + NEIGHBOURS).map((s) => s.text),
    };
  }

  async knownEmbeddings(campaignId: string, scope: PassageScope, model: string) {
    const out = new Map<string, number[]>();
    for (const p of this.rows)
      if (inScope(p, campaignId, scope) && p.model === model && p.embedding)
        out.set(p.text, p.embedding);
    return out;
  }

  async missingEmbeddings(campaignId: string, limit: number) {
    return this.rows
      .filter((p) => p.campaignId === campaignId && p.embedding === null)
      .slice(0, limit)
      .map((p) => ({ id: p.id, text: p.text }));
  }

  async setEmbeddings(rows: { id: string; embedding: number[]; model: string }[]) {
    for (const r of rows) {
      const p = this.rows.find((x) => x.id === r.id);
      if (p) {
        p.embedding = r.embedding;
        p.model = r.model;
      }
    }
  }
}

const vec = (v: number[]): string => `[${v.join(',')}]`;
const HEADLINE = `'StartSel=<mark>,StopSel=</mark>,MaxWords=30,MinWords=10,MaxFragments=1'`;

/** Every lexeme of the query, OR-ed (for highlighting): `$n` is the query text. Backslashes are dropped so
 *  `quote_literal` never produces an `E'…'` string `to_tsquery` cannot read. */
const allWords = (n: number) =>
  `to_tsquery('simple', coalesce((SELECT string_agg(quote_literal(l), ' | ')
     FROM unnest(tsvector_to_array(to_tsvector('english', $${n}))) AS l WHERE l NOT LIKE '%\\%'), ''))`;
/**
 * The words full-text searches for: `$c` the campaign id, `$n` the query text. The query's rare words OR-ed (those in
 * at most max(5, 2%) of the campaign's passages, or not counted yet: added since the last recount, so new), which is
 * fast at any size (spike, 2026-12-04). When none is rare, every word AND-ed, as History search does: a query of
 * common words still finds the passages that hold them all (2026-12-05), and an AND stays selective.
 */
const searchWords = (c: number, n: number) =>
  `to_tsquery('simple', coalesce(
     (SELECT string_agg(quote_literal(l), ' | ')
        FROM unnest(tsvector_to_array(to_tsvector('english', $${n}))) AS l
        LEFT JOIN recall_lexemes d ON d.campaign_id = $${c} AND d.word = l
       WHERE (d.word IS NULL OR d.ndoc <= greatest(${RARE_MIN_DOCS}, ${RARE_FRACTION} * d.total))
         AND l NOT LIKE '%\\%'),
     (SELECT string_agg(quote_literal(l), ' & ')
        FROM unnest(tsvector_to_array(to_tsvector('english', $${n}))) AS l WHERE l NOT LIKE '%\\%'),
     ''))`;

interface Row {
  id: string;
  campaign_id: string;
  source: PassageSource;
  recording_id: string | null;
  at_ms: string | number | null;
  ref: string | null;
  media_id: string | null;
  page: number | null;
  label: string;
  visibility: 'table' | 'dm';
  audience: Audience;
  text: string;
  snippet?: string | null;
}
const fromRow = (r: Row): Passage => ({
  id: r.id,
  campaignId: r.campaign_id,
  source: r.source,
  recordingId: r.recording_id,
  atMs: r.at_ms === null ? null : Number(r.at_ms),
  ref: r.ref,
  mediaId: r.media_id,
  page: r.page,
  label: r.label,
  visibility: r.visibility,
  audience: r.audience,
  text: r.text,
  ...(r.snippet ? { snippet: r.snippet } : {}),
});
const COLUMNS =
  'id, campaign_id, source, recording_id, at_ms, ref, media_id, page, label, visibility, audience, text';

export class PostgresPassageStore implements PassageStore {
  constructor(private readonly pool: pg.Pool) {}

  async replace(campaignId: string, scope: PassageScope, passages: PassageInput[]): Promise<void> {
    assertInScope(campaignId, scope, passages);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `DELETE FROM recall_passages WHERE campaign_id = $1 AND source = $2
           AND ($3::uuid IS NULL OR recording_id = $3::uuid) AND ($4::text IS NULL OR ref = $4::text)`,
        [campaignId, scope.source, scope.recordingId ?? null, scope.ref ?? null],
      );
      const now = Date.now();
      const ids = passageIds(passages);
      for (const [i, p] of passages.entries())
        await client.query(
          `INSERT INTO recall_passages (id, campaign_id, source, recording_id, at_ms, ref, label, visibility,
             source_ids, text, embedding, model, created_at, media_id, page, audience)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::public.vector, $12, $13, $14, $15, $16)`,
          [
            ids[i],
            p.campaignId,
            p.source,
            p.recordingId,
            p.atMs,
            p.ref,
            p.label,
            p.visibility,
            p.sourceIds,
            p.text,
            p.embedding ? vec(p.embedding) : null,
            p.model,
            now,
            p.mediaId ?? null,
            p.page ?? null,
            p.audience,
          ],
        );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async refreshLexemes(campaignId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM recall_lexemes WHERE campaign_id = $1', [campaignId]);
      // ts_stat takes its query as text; the campaign id is a UUID we have read back from Postgres, quoted here.
      await client.query(
        `INSERT INTO recall_lexemes (campaign_id, word, ndoc, total)
         SELECT $1::uuid, word, ndoc, (SELECT count(*) FROM recall_passages WHERE campaign_id = $1::uuid)
           FROM ts_stat(format('SELECT tsv FROM recall_passages WHERE campaign_id = %L', $1::text))`,
        [campaignId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async hybrid(
    campaignId: string,
    q: string,
    vector: number[] | null,
    model: string,
    filter: { recordingIds?: string[]; audience?: 'members' },
    pool = DEFAULT_POOL,
  ) {
    const where = `campaign_id = $1 AND ($2::uuid[] IS NULL OR recording_id IS NULL OR recording_id = ANY ($2))
      AND ($5::text IS NULL OR audience = $5)`;
    const args: unknown[] = [
      campaignId,
      filter.recordingIds ?? null,
      q,
      pool,
      filter.audience ?? null,
    ];
    const text = `SELECT id, row_number() OVER (ORDER BY rank DESC, id) AS rn FROM (
        SELECT id, ts_rank(tsv, query) AS rank FROM recall_passages, ${searchWords(1, 3)} AS query
         WHERE ${where} AND tsv @@ query ORDER BY rank DESC, id LIMIT $4) t`;
    let vectorCte = `SELECT NULL::uuid AS id, 0::bigint AS rn WHERE false`;
    if (vector) {
      args.push(vec(vector), model);
      vectorCte = `SELECT id, row_number() OVER (ORDER BY dist, id) AS rn FROM (
          SELECT id, embedding OPERATOR(public.<=>) $6::public.vector AS dist FROM recall_passages
           WHERE ${where} AND model = $7 AND embedding IS NOT NULL
           ORDER BY embedding OPERATOR(public.<=>) $6::public.vector LIMIT $4) v`;
    }
    const sql = `WITH v AS (${vectorCte}), f AS (${text})
       SELECT (SELECT coalesce(array_agg(id ORDER BY rn), '{}') FROM v) AS v,
              (SELECT coalesce(array_agg(id ORDER BY rn), '{}') FROM f) AS f`;
    const { rows } = vector
      ? await withIterativeScan(this.pool, (q) => q.query<{ v: string[]; f: string[] }>(sql, args))
      : await this.pool.query<{ v: string[]; f: string[] }>(sql, args);
    return { vector: rows[0]!.v, text: rows[0]!.f };
  }

  async get(ids: string[], q?: string): Promise<Passage[]> {
    if (ids.length === 0) return [];
    const snippet = q
      ? `, ts_headline('english', text, ${allWords(2)}, ${HEADLINE}) AS snippet`
      : '';
    const { rows } = await this.pool.query<Row>(
      `SELECT ${COLUMNS}${snippet} FROM recall_passages WHERE id = ANY ($1::uuid[])`,
      q ? [ids, q] : [ids],
    );
    const byId = new Map(rows.map((r) => [r.id, fromRow(r)]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  async context(id: string) {
    const { rows } = await this.pool.query<Row>(
      `SELECT ${COLUMNS} FROM recall_passages WHERE id = $1`,
      [id],
    );
    if (!rows[0]) return undefined;
    const p = fromRow(rows[0]);
    const sibs = (
      await this.pool.query<Row>(
        `SELECT ${COLUMNS} FROM recall_passages
          WHERE campaign_id = $1 AND source = $2 AND recording_id IS NOT DISTINCT FROM $3::uuid
            AND ($4::bigint IS NOT NULL OR ref IS NOT DISTINCT FROM $5)
          ORDER BY at_ms NULLS LAST, created_at, id`,
        [p.campaignId, p.source, p.recordingId, p.atMs, p.ref],
      )
    ).rows.map(fromRow);
    const i = sibs.findIndex((s) => s.id === id);
    return {
      passage: p,
      before: sibs.slice(Math.max(0, i - NEIGHBOURS), i).map((s) => s.text),
      after: sibs.slice(i + 1, i + 1 + NEIGHBOURS).map((s) => s.text),
    };
  }

  async knownEmbeddings(campaignId: string, scope: PassageScope, model: string) {
    const { rows } = await this.pool.query<{ text: string; embedding: string }>(
      `SELECT DISTINCT ON (text) text, embedding::text AS embedding FROM recall_passages
        WHERE campaign_id = $1 AND source = $2
          AND ($3::uuid IS NULL OR recording_id = $3::uuid) AND ($4::text IS NULL OR ref = $4::text)
          AND model = $5 AND embedding IS NOT NULL`,
      [campaignId, scope.source, scope.recordingId ?? null, scope.ref ?? null, model],
    );
    return new Map(rows.map((r) => [r.text, JSON.parse(r.embedding) as number[]]));
  }

  async missingEmbeddings(campaignId: string, limit: number) {
    const { rows } = await this.pool.query<{ id: string; text: string }>(
      'SELECT id, text FROM recall_passages WHERE campaign_id = $1 AND embedding IS NULL ORDER BY created_at, id LIMIT $2',
      [campaignId, limit],
    );
    return rows;
  }

  async setEmbeddings(rows: { id: string; embedding: number[]; model: string }[]) {
    for (const r of rows)
      await this.pool.query(
        'UPDATE recall_passages SET embedding = $2::public.vector, model = $3 WHERE id = $1',
        [r.id, vec(r.embedding), r.model],
      );
  }
}

/**
 * Runs a nearest-neighbour query with pgvector's iterative index scan on (second review, 2026-12-12). The HNSW index
 * covers every campaign; without this it hands back its best 40 across all of them and the campaign filter runs after,
 * so a smaller campaign could get few or no matches by meaning. With it, the scan keeps going until the filter is met.
 * Settings are local to the transaction. Needs pgvector 0.8 (the bundle pins 0.8.7).
 */
export async function withIterativeScan<T>(
  pool: pg.Pool,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL hnsw.iterative_scan = relaxed_order');
    await client.query('SET LOCAL hnsw.ef_search = 100');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
