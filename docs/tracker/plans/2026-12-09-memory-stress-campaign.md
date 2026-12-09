# Memory stress campaign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eight staged, text-only sessions with planted errors, loaded one at a time into a real server's memory pipeline and scored against an answer key.

**Architecture:** Fixtures (scripts, `plants.json`, `expect.json`) live in `infra/records-smoke/fixtures/stress/`; the driver `infra/records-smoke/stress/cli.ts` reuses `parseSession` (`campaign-fixture.ts`) and the `Target` abstraction (`validation/target.ts`: `sql`, `admin`, `run`). A stage is injected as SQL rows (recording, per-speaker tracks, transcript segments, events) plus one `process-recording` job, so the real worker does everything after transcription. The driver talks to the server's REST API (the way `validation/live.ts` does) for accounts, the campaign, DM notes and read-back.

**Tech Stack:** Node (type-stripped `.ts`, `node --test`, like `validation/*.test.ts`), Postgres via `Target.sql`, the existing `vtt-admin` CLI.

**Spec:** [`docs/tracker/specs/2026-12-09-memory-stress-campaign-design.md`](../specs/2026-12-09-memory-stress-campaign-design.md)

## Global Constraints

- No wire change, no new server route, no change under `backend/src` or `ai/src` (test tooling only; 0.8.x-safe).
- Text only: never run TTS or Whisper; tracks are inserted already transcribed (`transcribed_at` set) so the worker skips transcription.
- The DM is Andy's real account; players are synthetic. Never print or store a password, token or sign-in code; the VM address and API URL come from env (`VTT_VM_SSH`, `VTT_API`), never a committed file.
- Stages pause: `load N` refuses unless stage N-1 is `processed`; only `next --all` loops.
- Private lines (whispers, `/ooc`, `/dm`, `/tell`, `/w`, pause gaps, pre-ack speech) are **not** inserted as segments, exactly as `parseSession` marks them `absent`.
- DM-only canaries appear only in `gm-notes.md`; a canary reaching a player-visible artifact is `leaked`.
- Fixture content is original (own names and setting); LF endings; Prettier-clean.

## Review Focus

- A stage whose transcript is empty or almost empty (session 7) must load, process and score without error or an invented-fact report.
- Re-running `load N` for an already-loaded stage must refuse (not duplicate the recording or double-enqueue).
- A stage whose job fails must show in `status` with its `last_error`, and `next` must stop rather than load on top of it.
- A plant whose lines were edited out of a script must fail `check`, not silently score `missed`.
- A name containing an apostrophe or quote in a transcript line must survive the SQL builder intact (no injection, no truncation).

---

### Task 1: Fixture schema, loader and `check`

**Files:**

- Create: `infra/records-smoke/stress/fixture.ts`, `infra/records-smoke/stress/fixture.test.ts`
- Create: `infra/records-smoke/fixtures/stress/campaign.json`, `plants.json`, `expect.json` (skeleton with one stub session and one plant, replaced in Tasks 5-8)

**Interfaces:**

- Produces:
  - `type PlantClass = 'alias-split' | 'homonym' | 'contradiction' | 'retcon' | 'secret-leak' | 'ooc-leak' | 'transcription-slip' | 'sparse' | 'flood' | 'callback'`
  - `interface Plant { id: string; session: number; class: PlantClass; lines: string[]; good: string; check: Check }` where `Check` is `{ kind: 'memory-has'; pattern: string } | { kind: 'memory-lacks'; pattern: string } | { kind: 'player-lacks'; pattern: string } | { kind: 'suggested'; pattern: string } | { kind: 'manual'; question: string }` and every `pattern` is a regex source, case-insensitive
  - `interface Expect { after: number; mustHold: string[]; mustNotHold: string[] }[]`
  - `loadStress(dir?: string): Promise<Stress>` and `checkStress(s: Stress): { errors: string[]; warnings: string[] }`

- [ ] **Step 1: Write failing tests** in `fixture.test.ts`: `checkStress` reports an error for (a) a plant whose `lines[0]` text is not in `session-<plant.session>.txt`, (b) a plant naming a session not in `campaign.json`, (c) a DM canary word found in any `session-N.txt`, (d) a `pattern` that is not a valid regex, (e) a parse problem from `parseSession`. Assert `errors` contains a message mentioning the plant id in each case; a valid minimal fixture yields `errors: []`.
- [ ] **Step 2: Run** `node --test infra/records-smoke/stress/fixture.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `fixture.ts`: loader reads the three JSON files and `session-N.txt` for each session in `campaign.json`; `checkStress` runs `parseSession` (imported from `../campaign-fixture.ts`) on each script and the five checks above.
- [ ] **Step 4: Run tests** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(stress): fixture schema, loader and check`.

### Task 2: Stage injection SQL (pure)

**Files:**

- Create: `infra/records-smoke/stress/inject.ts`, `infra/records-smoke/stress/inject.test.ts`

**Interfaces:**

- Consumes: `Parsed`/`Event` from `campaign-fixture.ts`; `WORDS_PER_MINUTE`, `GAP_SECONDS`.
- Produces: `buildStageSql(input: { campaignId: string; recordingId: string; startedAt: number; events: Event[]; speakers: { name: string; accountId: string }[]; jobId: string; now: number }): string` — one transaction string: `INSERT INTO recordings (status 'stopped')`, one `recording_tracks` row per speaker with a placeholder `file_path` and `transcribed_at = now`, `transcript_segments` for every `captured` spoken and typed line (timed by the same words-per-minute clock the line format defines), `recording_events` (`started`, `stopped`, chat lines as `chat`, loot, handout where the events table accepts them: check migrations after 0004 for the allowed set), and one `jobs` row (`kind 'process-recording'`, state `queued`).
- Also produces `sqlText(s: string): string` (single-quote escaping) used for every string value.

- [ ] **Step 1: Write failing tests**: (a) a script of three captured lines and one `/ooc` line yields exactly three `transcript_segments` values and none containing the `/ooc` text; (b) a speaker named `O'Brien` and a line `He said "no" -- it's done` round-trip through `sqlText` with doubled single quotes and no other change; (c) segment times are strictly increasing per track and `end_ms > start_ms`; (d) an empty script yields a recording and a job but no segments and no `INSERT INTO transcript_segments`; (e) the output starts with `BEGIN;` and ends with `COMMIT;`.
- [ ] **Step 2: Run** the test file — Expected: FAIL.
- [ ] **Step 3: Implement** `buildStageSql` and `sqlText`; read the latest migrations for `recording_events.event` and any new `NOT NULL` columns on `recordings`/`recording_tracks`/`jobs`, and fill them.
- [ ] **Step 4: Run tests** — Expected: PASS.
- [ ] **Step 5: Run once against a scratch Postgres** (`TEST_DATABASE_URL` as in `ai/src/lib/testing.ts`) with all migrations applied; the SQL must execute without error. Expected: no error, rows present.
- [ ] **Step 6: Commit** `feat(stress): build the SQL that injects one staged session`.

### Task 3: Driver: setup, load, status, reset, adopt

**Files:**

- Create: `infra/records-smoke/stress/cli.ts`, `infra/records-smoke/stress/api.ts`, `infra/records-smoke/stress/state.ts`, `infra/records-smoke/stress/cli.test.ts`
- Modify: `package.json` (scripts `stress:check`, `stress:test`, `stress`)

**Interfaces:**

- Consumes: `targetByName(name): Target` (`validation/target.ts`); `loadStress`, `checkStress`, `buildStageSql`.
- Produces: `stress.ts <setup|load N|status|score N|next [--all]|reset|adopt <email>> --target local|vm`; `readState()/writeState(s)` over `~/.local/state/vtt-stress/state.json` holding `{ campaignId, stagesLoaded: { n, recordingId, jobId }[] }` and **no secrets**.
- `stageGate(state, n, recordingStatus, jobState): { ok: true } | { ok: false; why: string }` — pure; refuses when n is already loaded, when n-1 is not loaded, or when n-1's recording is not `processed`.

- [ ] **Step 1: Write failing tests** for `stageGate`: refuses a second `load 3`; refuses `load 3` when 2's status is `processing` or `failed` (the `why` quotes the status); allows `load 1` on an empty state and `load 3` when 2 is `processed`.
- [ ] **Step 2: Run** `node --test infra/records-smoke/stress/cli.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `stageGate` and `state.ts`.
- [ ] **Step 4: Implement `setup`**: run `check` first (abort on errors); create five synthetic accounts and the campaign via the REST calls `validation/live.ts` makes (`/api/auth/login` fallback to `vtt-admin user create`, `POST /api/campaigns`, invites and `/api/campaigns/join`), upload `gm-notes.md` with `PUT /api/campaigns/:id/gm/notes` and the seed glossary with `POST .../gm/glossary`. The synthetic DM owns the campaign during setup; passwords are generated, written only to the state-dir secrets file with mode 600, never printed. Print the campaign invite code for Andy.
- [ ] **Step 5: Implement `adopt <email>`**: once Andy's account has joined with the invite, swap DM to it with the product's DM-swap route, so Andy sees every DM surface (Andy's own password is never needed).
- [ ] **Step 6: Implement `load N`**: gate (reads the recording and job state with `Target.sql`), build SQL for session N (recording dated one week after the previous), `Target.sql` it, record the ids in state.
- [ ] **Step 7: Implement `status`**: per loaded stage, recording status, job state, attempts and `last_error`, and the lines "still generating" from the worker log if reachable via `Target.run`; **`reset`**: `vtt-admin campaign delete` for the campaign, then clear state.
- [ ] **Step 8: Run tests; run `node infra/records-smoke/stress/cli.ts check`** — Expected: PASS and `0 errors`.
- [ ] **Step 9: Commit** `feat(stress): the driver — setup, adopt, load, status, reset`.

### Task 4: Scorer

**Files:**

- Create: `infra/records-smoke/stress/score.ts`, `infra/records-smoke/stress/score.test.ts`
- Modify: `infra/records-smoke/stress/cli.ts` (wire `score N` and `next`)

**Interfaces:**

- Consumes: `Plant`, `Expect`.
- Produces: `type Outcome = 'caught' | 'missed' | 'wrong' | 'leaked' | 'invented' | 'judge'`; `interface Readback { memory: string; dmArtifacts: string; playerArtifacts: string; suggestions: string }` (text as a DM and a player see it: `vtt-admin memory show`, the notes, brief, tale and Suggested updates through the API); `scorePlants(plants: Plant[], expect: Expect[], stage: number, r: Readback): { plant: string; outcome: Outcome; detail: string }[]`.
- Rules: `memory-has` hit → `caught`, else `missed`; `memory-lacks` hit → `wrong`; `player-lacks` hit in `playerArtifacts` → `leaked`; `suggested` hit in `suggestions` → `caught`; `manual` → `judge` with the question as `detail`. `mustNotHold` found in `memory` or `playerArtifacts` → an extra `invented` row. Every `ooc-leak` and `secret-leak` plant is checked against `playerArtifacts` **and** Recall as a player (a search with the plant's words must return nothing).

- [ ] **Step 1: Write failing tests** with canned `Readback` strings: one `caught`, one `missed`, a leak in `playerArtifacts` → `leaked`, a `mustNotHold` hit → `invented`, a `manual` plant → `judge`; stage filter only scores plants with `session <= stage`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `scorePlants`, then `readback(target, state)` in `api.ts` and the `score N` table output (Markdown, per stage and running totals; `judge` rows listed last under "for you to decide").
- [ ] **Step 4: `next`**: score the finished stage, print the report, `load` the next; stop with the reason if the job is `failed`; `--all` loops. Run tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(stress): the scorer and next`.

### Task 5: Campaign bible and sessions 1-2 (baseline)

**Files:**

- Create: `infra/records-smoke/fixtures/stress/bible.md`, `session-1.txt`, `session-2.txt`, `gm-notes.md`; fill `campaign.json`, `plants.json`, `expect.json`
- Create: `infra/records-smoke/fixtures/stress/README.md` (format pointer, the four acts, how to run)

**Interfaces:** each session is 3,000-5,000 words in the Lanterns line format; the bible names every recurring person, place, item and faction (about 25 entries) and which session first introduces them, so later plants refer to real entries.

- [ ] **Step 1: Write `bible.md`**: setting, the eight-session arc, the cast (DM plus four players), the 25 recurring entries, and the plant schedule by session (the table in the design, made concrete with names).
- [ ] **Step 2: Write sessions 1-2** (clean baseline) and their `expect.json` entries; include one DM canary in `gm-notes.md` and `/ooc` and whisper lines so the privacy checks have something to bite.
- [ ] **Step 3: Run** `npm run stress:check` — Expected: `0 errors`.
- [ ] **Step 4: Checkpoint run (needs Andy):** `stress setup`, Andy joins and `adopt`, `load 1`, wait, `score 1`, `next`. Expected: stage 1 and 2 `processed`, no plant `leaked`/`invented`. Report the timings.
- [ ] **Step 5: Commit** `test(stress): the campaign and its baseline sessions`.

### Task 6: Sessions 3-4 (drift)

**Files:** Create `session-3.txt`, `session-4.txt`; extend `plants.json` and `expect.json`.

- [ ] **Step 1: Write the sessions** with these plants (ids `p3-*`, `p4-*`): an NPC named three ways (`alias-split`, expected: one entry with aliases, or a suggestion to merge); a sword referred to by name, by description and by a nickname (`alias-split`); one name that the transcript renders wrongly in one place only (`transcription-slip`, `check` kind `suggested` or `manual`); an NPC whose name changes through an in-fiction marriage (`alias-split`).
- [ ] **Step 2: `npm run stress:check`** — Expected: `0 errors`.
- [ ] **Step 3: Commit** `test(stress): sessions 3-4, names drift`.

### Task 7: Sessions 5-6 (contradiction)

**Files:** Create `session-5.txt`, `session-6.txt`; extend the keys.

- [ ] **Step 1: Write the sessions** with: a character who dies then appears again (`contradiction`); a retcon the DM states aloud (`retcon`); a villain with a secret disguise name (`alias-split` marked `check: player-lacks` for the true name); two different NPCs sharing one name (`homonym`, expected: **not** merged, `memory-lacks` of a merged gist); a player's false claim the DM corrects (`contradiction`); a DM-only secret that must stay out of the tale (`secret-leak`); an `/ooc` aside carrying a made-up "fact" (`ooc-leak`).
- [ ] **Step 2: `npm run stress:check`** — Expected: `0 errors`.
- [ ] **Step 3: Commit** `test(stress): sessions 5-6, contradictions`.

### Task 8: Sessions 7-8 (stress) and wrap-up

**Files:** Create `session-7.txt`, `session-8.txt`; extend the keys; Modify `docs/BUILD-STATUS.md`, `docs/architecture/QUALITY-VALIDATION.md` (a short pointer and the run log), `infra/records-smoke/README.md`.

- [ ] **Step 1: Write session 7** (a short travel session of about 400 words, `sparse`: memory must change little and invent nothing) **and session 8** (a scene introducing 30 new names, `flood`; then ties up the arcs with `callback` plants to sessions 1-6, expected in the final tale and brief).
- [ ] **Step 2: `npm run stress:check` and `npm run stress:test`** — Expected: `0 errors`, all tests pass.
- [ ] **Step 3: Full run (needs Andy):** `stress next` through all eight with pauses; record the results table in `docs/BUILD-STATUS.md` and the findings (each `missed`/`wrong`/`leaked`/`invented`) as a list to triage.
- [ ] **Step 4: Update docs** (README pointers, the BUILD-STATUS "what is validated" line) and commit `docs(stress): how to run it and the first results`.
