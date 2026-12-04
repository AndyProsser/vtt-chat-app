// Recall spike: full-text, vector and hybrid (RRF) search over the spike database, scored and timed
// (design: "How a query is answered"). Throwaway.
// Usage: DATABASE_URL=… OLLAMA_URL=… node search.ts score <schema>
//        DATABASE_URL=… OLLAMA_URL=… node search.ts time <schema> [runs=5] [label]
import { readFileSync, appendFileSync, mkdirSync } from 'node:fs';
import pg from 'pg';
import { embed, truncateNormalise, vec } from './embed.ts';

export type Method =
  | 'fts-and'
  | 'fts-or'
  | 'fts-rare'
  | 'v768'
  | 'v256'
  | 'hybrid768'
  | 'hybrid256'
  | 'hybrid768r'
  | 'hybrid256r';
export const METHODS: Method[] = [
  'fts-and',
  'fts-or',
  'fts-rare',
  'v768',
  'v256',
  'hybrid768',
  'hybrid256',
  'hybrid768r',
  'hybrid256r',
];
const isFts = (m: Method): boolean => m.startsWith('fts');
const POOL = 40;
const TOP = 10;

/** Reciprocal rank fusion: score = Σ 1/(k + rank), rank from 1; ties keep first-seen order. */
export function rrf(lists: string[][], k = 60): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists)
    list.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1)));
  return [...scores].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}

export const hitsAt = (ids: string[], expect: string[], n: number): boolean =>
  ids.slice(0, n).some((id) => expect.includes(id));

export function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)];
}

const FTS_AND = `websearch_to_tsquery('english', $1)`;
const FTS_OR = `to_tsquery('simple', coalesce((SELECT string_agg(quote_literal(l), ' | ')
                  FROM unnest(tsvector_to_array(to_tsvector('english', $1))) AS l), ''))`;
/** OR over only the query's rare lexemes (in at most max(5, 2%) of passages): full-text's job in hybrid is exact
 *  rare words such as names; common words match thousands of rows and cost seconds at 800 sessions. */
const ftsRare = (
  schema: string,
): string => `to_tsquery('simple', coalesce((SELECT string_agg(quote_literal(l), ' | ')
                  FROM unnest(tsvector_to_array(to_tsvector('english', $1))) AS l
                  JOIN ${schema}.lexeme_df d ON d.word = l WHERE d.ndoc <= greatest(5, 0.02 * d.total)), ''))`;

/** Per-schema lexeme document counts for `ftsRare` (built once, like the stats a product build would keep). */
export async function ensureLexemeDf(db: pg.Client, schema: string): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS ${schema}.lexeme_df AS
    SELECT word, ndoc, (SELECT count(*) FROM ${schema}.passages) AS total
      FROM ts_stat('SELECT tsv FROM ${schema}.passages')`);
  await db.query(`CREATE INDEX IF NOT EXISTS lexeme_df_word ON ${schema}.lexeme_df (word)`);
}

export async function search(
  db: pg.Client,
  schema: string,
  q: string,
  method: Method,
  ollamaUrl: string,
): Promise<{ ids: string[]; embedMs: number; sqlMs: number }> {
  let embedMs = 0;
  let v: number[] = [];
  if (!isFts(method)) {
    const t = Date.now();
    [v] = await embed(ollamaUrl, [`search_query: ${q}`]);
    embedMs = Date.now() - t;
  }
  const col = method.includes('256') ? 'e256' : 'e768';
  const qv = vec(col === 'e256' ? truncateNormalise(v, 256) : v);
  const fts = (expr: string, limit: number): string =>
    `SELECT id FROM ${schema}.passages, ${expr} AS query WHERE tsv @@ query
      ORDER BY ts_rank(tsv, query) DESC LIMIT ${limit}`;
  const vsql = (n: number): string =>
    `SELECT id FROM ${schema}.passages ORDER BY ${col} <=> $1::vector LIMIT ${n}`;
  const t = Date.now();
  let ids: string[];
  const ftsExpr = { 'fts-and': FTS_AND, 'fts-or': FTS_OR, 'fts-rare': ftsRare(schema) };
  if (isFts(method)) {
    ids = (await db.query(fts(ftsExpr[method as keyof typeof ftsExpr], TOP), [q])).rows.map(
      (r) => r.id as string,
    );
  } else if (method === 'v768' || method === 'v256') {
    ids = (await db.query(vsql(TOP), [qv])).rows.map((r) => r.id as string);
  } else {
    // One round trip: both candidate lists, each in rank order.
    // row_number() over the already-ordered subquery output carries each list's rank into array_agg's ORDER BY
    // (array_agg over a CTE alone does not promise order).
    const sql = `WITH v AS (SELECT id, row_number() OVER () AS rn FROM (${vsql(POOL)}) a),
                      f AS (SELECT id, row_number() OVER () AS rn FROM (${fts((method.endsWith('r') ? ftsRare(schema) : FTS_OR).replaceAll('$1', '$2'), POOL)}) b)
      SELECT (SELECT coalesce(array_agg(id ORDER BY rn), '{}') FROM v) AS v,
             (SELECT coalesce(array_agg(id ORDER BY rn), '{}') FROM f) AS f`;
    const row = (await db.query(sql, [qv, q])).rows[0] as { v: string[]; f: string[] };
    ids = rrf([row.v, row.f])
      .slice(0, TOP)
      .map((x) => x.id);
  }
  return { ids, embedMs, sqlMs: Date.now() - t };
}

interface Query {
  id: string;
  kind: string;
  q: string;
  expect: string[];
}

async function main(): Promise<void> {
  const [mode, schema, runsArg, label] = process.argv.slice(2);
  if (!/^[a-z0-9_]+$/.test(schema ?? ''))
    throw new Error('usage: search.ts score|time <schema> [runs] [label]');
  const ollama = process.env.OLLAMA_URL ?? 'http://vtt-ollama-1:11434';
  const queries = JSON.parse(readFileSync('fixtures/queries.json', 'utf8')) as Query[];
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  mkdirSync('results', { recursive: true });
  await ensureLexemeDf(db, schema);

  if (mode === 'score') {
    const rows: Record<string, Record<string, [number, number, number]>> = {};
    for (const m of METHODS)
      for (const qu of queries) {
        const { ids } = await search(db, schema, qu.q, m, ollama);
        const cell = ((rows[m] ??= {})[qu.kind] ??= [0, 0, 0]);
        cell[0] += hitsAt(ids, qu.expect, 3) ? 1 : 0;
        cell[1] += hitsAt(ids, qu.expect, 10) ? 1 : 0;
        cell[2] += 1;
        appendFileSync(
          'results/score-detail.jsonl',
          JSON.stringify({ schema, m, q: qu.id, ids }) + '\n',
        );
      }
    const kinds = [...new Set(queries.map((q) => q.kind))];
    console.log(
      `method      ${kinds.map((k) => k.padEnd(13)).join('')}total (hits@3 / hits@10 / n)`,
    );
    for (const m of METHODS) {
      const tot = [0, 0, 0];
      const cells = kinds.map((k) => {
        const [a, b, n] = rows[m][k];
        tot[0] += a;
        tot[1] += b;
        tot[2] += n;
        return `${a}/${b}/${n}`.padEnd(13);
      });
      console.log(`${m.padEnd(12)}${cells.join('')}${tot.join('/')}`);
    }
  } else if (mode === 'time') {
    const runs = Number(runsArg ?? 5);
    for (const m of (process.env.METHODS?.split(',') ?? [
      'fts-or',
      'v256',
      'hybrid256',
      'hybrid768',
    ]) as Method[]) {
      const embedMs: number[] = [];
      const sqlMs: number[] = [];
      const total: number[] = [];
      for (let r = 0; r < runs; r++)
        for (const qu of queries) {
          const s = await search(db, schema, qu.q, m, ollama);
          embedMs.push(s.embedMs);
          sqlMs.push(s.sqlMs);
          total.push(s.embedMs + s.sqlMs);
        }
      const line = {
        label: label ?? 'idle',
        schema,
        m,
        n: total.length,
        p50: percentile(total, 50),
        p95: percentile(total, 95),
        embedP50: percentile(embedMs, 50),
        sqlP50: percentile(sqlMs, 50),
        sqlP95: percentile(sqlMs, 95),
      };
      console.log(JSON.stringify(line));
      appendFileSync('results/timing.jsonl', JSON.stringify(line) + '\n');
    }
  } else throw new Error(`unknown mode ${mode}`);
  await db.end();
}

if (import.meta.main) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
