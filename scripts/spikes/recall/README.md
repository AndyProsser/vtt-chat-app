# Recall spike (Stage 16, step 1) — throwaway

Proves the [campaign memory and Recall design](../../../docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md)
on the dev VM before the protocol 6 wire is frozen. Plan:
[2026-12-04-0.8.0-recall-spike-plan.md](../../../docs/tracker/plans/2026-12-04-0.8.0-recall-spike-plan.md).

Nothing here is product code. `fixtures/` and `results/` hold real campaign text and are git-ignored.

## Steps

1. `postgres/` — Postgres 18 Alpine with pgvector (pinned `PGVECTOR_VERSION`, pattern from
   [MiGoller/postgres-pgvector](https://github.com/MiGoller/postgres-pgvector)). `compose.yml` runs it as project
   `recall-spike` on the real stack's network (`vtt_default`) to reach its Ollama.
2. `export.ts` / `chunk.ts` — read-only export of one campaign into `fixtures/passages.jsonl`.
3. `embed.ts` — `nomic-embed-text` embeddings at 768 and 256 dimensions into the spike database.
4. `fixtures/queries.json` — the test searches, checked by Andy.
5. `search.ts` — full-text, vector and hybrid (RRF) search, scored and timed.

## Results

Full results and decisions: [the design's spike section](../../../docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md#spike-results-2026-12-04).

- **Image (2026-12-04):** `postgres:18-alpine` + pgvector **v0.8.7** builds on the VM; `CREATE EXTENSION vector`
  and `halfvec` work.
- **Volume takeover (2026-12-04):** a `pg_basebackup` copy of the dev VM's real Postgres 18 Alpine volume (12 MB)
  started on the spike image with only normal crash recovery; `CREATE EXTENSION vector` and `amcheck` succeeded and
  **all 73 user btree indexes passed `bt_index_check`** — no collation breakage, so the product image can be a plain
  image swap. The copy was deleted afterwards.
