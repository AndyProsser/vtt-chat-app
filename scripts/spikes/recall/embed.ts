// Recall spike: embed fixture passages with nomic-embed-text and load them (design: "Indexing"). Throwaway.
// Usage: DATABASE_URL=… OLLAMA_URL=http://vtt-ollama-1:11434 node embed.ts <schema> <fixtures/passages*.jsonl>
// The schema is recreated from scratch on every run (spike database only).
import { readFileSync } from 'node:fs';
import pg from 'pg';

/** Matryoshka truncation: keep the first `dims` values and rescale to unit length, so cosine distance stays right. */
export function truncateNormalise(v: number[], dims: number): number[] {
  const cut = v.slice(0, dims);
  const len = Math.hypot(...cut);
  return cut.map((x) => x / len);
}

export const vec = (v: number[]): string => `[${v.join(',')}]`;

/** A synthetic neighbour of `v` (gaussian noise of `sigma` per dimension, renormalised): stands in for an embedding of
 *  a scale copy, so timing runs need not embed 98k passages on a no-AVX CPU (ledger ruling, Task 3). */
export function perturb(v: number[], sigma: number): number[] {
  const g = (): number =>
    Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  return truncateNormalise(
    v.map((x) => x + g() * sigma),
    v.length,
  );
}

const BATCH = 8;

export async function embed(
  ollamaUrl: string,
  inputs: string[],
  model = 'nomic-embed-text',
): Promise<number[][]> {
  const res = await fetch(`${ollamaUrl}/v1/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, input: inputs }),
  });
  if (!res.ok) throw new Error(`embeddings ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { data: { index: number; embedding: number[] }[] };
  return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

interface Passage {
  id: string;
  sessionNo: number;
  sourceType: string;
  ref: string;
  text: string;
}

async function main(): Promise<void> {
  const [schema, file] = process.argv.slice(2);
  const ollama = process.env.OLLAMA_URL ?? 'http://vtt-ollama-1:11434';
  if (!schema || !file || !/^[a-z0-9_]+$/.test(schema))
    throw new Error('usage: embed.ts <schema> <file>');
  const passages = readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Passage);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await db.query(`CREATE SCHEMA ${schema}`);
  await db.query(`SET search_path = ${schema}, public`);
  await db.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

  // DERIVE_FROM=<schema>: copies `c<k>-p<n>` take p<n>'s real vector from that schema (k = 0 as is, else perturbed).
  const derive = process.env.DERIVE_FROM;
  const base = new Map<string, number[]>();
  if (derive) {
    if (!/^[a-z0-9_]+$/.test(derive)) throw new Error('bad DERIVE_FROM');
    for (const r of (await db.query(`SELECT id, e768::text AS v FROM ${derive}.passages`)).rows as {
      id: string;
      v: string;
    }[])
      base.set(r.id, JSON.parse(r.v) as number[]);
  }
  const vectorsFor = async (batch: Passage[]): Promise<number[][]> => {
    if (!derive)
      return embed(
        ollama,
        batch.map((p) => `search_document: ${p.text}`),
      );
    return batch.map((p) => {
      const [, k, orig] = /^c(\d+)-(.*)$/.exec(p.id) ?? [];
      const v = base.get(orig);
      if (!v) throw new Error(`no base vector for ${p.id}`);
      return k === '0' ? v : perturb(v, 0.02);
    });
  };

  const started = Date.now();
  let embedMs = 0;
  for (let i = 0; i < passages.length; i += BATCH) {
    const batch = passages.slice(i, i + BATCH);
    const t = Date.now();
    const vs = await vectorsFor(batch);
    embedMs += Date.now() - t;
    const args: unknown[] = [];
    const rows = batch.map((p, j) => {
      args.push(
        p.id,
        p.sessionNo,
        p.sourceType,
        p.ref,
        p.text,
        vec(vs[j]),
        vec(truncateNormalise(vs[j], 256)),
      );
      const o = j * 7;
      return `($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7})`;
    });
    await db.query(
      `INSERT INTO passages (id, session_no, source_type, ref, text, e768, e256) VALUES ${rows.join(',')}`,
      args,
    );
    if ((i / BATCH) % 200 === 0) console.log(`${schema}: ${i + batch.length}/${passages.length}`);
  }
  const t = Date.now();
  await db.query('CREATE INDEX ON passages USING gin (tsv)');
  await db.query('CREATE INDEX ON passages USING hnsw (e768 vector_cosine_ops)');
  await db.query('CREATE INDEX ON passages USING hnsw (e256 vector_cosine_ops)');
  const indexMs = Date.now() - t;
  const size = await db.query(
    `SELECT pg_size_pretty(pg_total_relation_size('passages')) AS total,
            (SELECT pg_size_pretty(sum(pg_relation_size(indexrelid))) FROM pg_index
              WHERE indrelid = 'passages'::regclass) AS indexes`,
  );
  console.log(
    JSON.stringify({
      schema,
      passages: passages.length,
      embedPerSec: Math.round((passages.length / embedMs) * 1000),
      totalSec: Math.round((Date.now() - started) / 1000),
      indexSec: Math.round(indexMs / 1000),
      ...size.rows[0],
    }),
  );
  await db.end();
}

if (import.meta.main) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
