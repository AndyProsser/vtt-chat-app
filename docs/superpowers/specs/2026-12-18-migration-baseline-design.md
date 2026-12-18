# One migration baseline: design

**Status:** approved (Andy, 2026-12-18). Ships in 0.9.3.

## Why

80 migration files had piled up, several of them only moving data that no new install has. One file is easier to read
and to build a new feature on. It is tidiness: the runtime cost of the 80 files was negligible.

## Approaches

| Approach                                     | Trade-off                                                  |            |
| -------------------------------------------- | ---------------------------------------------------------- | ---------- |
| **A. One baseline replaces the files**       | A database older than 0.9.2 must run 0.9.2 once first      | **Chosen** |
| B. Baseline for new installs, old files kept | Upgrades from anywhere, but 81 files and two paths to test |            |
| C. Leave them                                | No risk, no tidying                                        |            |

A is cheap now: the only known install is already on 0.9.2.

## Behaviour

`backend/migrations/0081_baseline.sql` is the schema 0.9.2 had, plus the two single-row seeds. It is numbered after
`0080` so that a campaign file exported by 0.9.2 does not look newer than the server.

```mermaid
flowchart TD
  start[Server starts] --> has{Baseline recorded?}
  has -->|yes| later[Run later migrations]
  has -->|no| empty{Empty database?}
  empty -->|yes| run[Run the baseline] --> later
  empty -->|no| at{0080 recorded?}
  at -->|yes| record[Record the baseline, run nothing] --> later
  at -->|no| stop[Stop: run 0.9.2 once first. Nothing changed]
```

The same applies to a database restored from an old backup.

## Proof

The baseline is made with `pg_dump` from a database built by the 80 files, and the schema and rows it builds are
compared with that database's. The data-moving tests for the old files go with the files.
