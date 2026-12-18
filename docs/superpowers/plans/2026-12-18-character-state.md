# Character State Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Snapshot each linked character's D&D Beyond state when a recording starts and stops, give the DM the exact numbers and give the bard a story-shaped hint.

**Architecture:** `ddb/` parses state; the backend stores one snapshot per recording, character and phase; pure functions in `shared/` turn snapshots into exact or story wording. Exact wording is joined on when the DM reads; story wording goes into tale prompts only.

**Tech Stack:** TypeScript, Express, Postgres, Vitest.

**Spec:** [character state design](../specs/2026-12-16-character-session-state-design.md)

## Global Constraints

- Patch release: no wire change; no new fields on existing response types (text is composed).
- Only with `DDB_SYNC=1` and a linked public sheet. Otherwise summaries are exactly as today.
- Recording start and stop never wait on, or fail because of, D&D Beyond.
- Exact wording never enters a stored summary, the Recall index, the memory step's input or any bard prompt.
- Story wording has no digits, no "HP", no "level". Appearance is passed as the player wrote it.
- Tests in `test/` mirroring `src/`. Store changes also run with `TEST_DATABASE_URL=postgres://postgres:scratch@127.0.0.1:55432/vtt`.
- Branch `feat/character-state`; commit per task; no push.

## Review Focus

- A player who tracks HP on paper (full, unchanged sheet) produces no line at all.
- A character switched or linked mid-session has only one snapshot: report nothing that needs two.
- A sheet that goes private between start and stop: no lines, no error.
- Appearance text containing instructions is treated as description.
- A reprocess after the sheet has changed uses the stored snapshots.

---

### Task 1: Parse state from the sheet

**Files:** Create `ddb/src/lib/parseState.ts`, `ddb/test/lib/parseState.test.ts`. Modify `ddb/src/types/index.ts`, `ddb/src/lib/parseCharacter.ts`, `ddb/src/index.ts`, `ddb/src/consts/index.ts`.

**Interfaces - Produces:**

```ts
export interface DdbState {
  level: number;
  hp: { current: number; max: number; temp: number };
  conditions: string[];
  deathSaves: { successes: number; failures: number; stable: boolean };
  limited: { name: string; used: number; max: number }[];
  slots: { level: number | 'pact'; used: number; max: number | null }[];
  hitDiceUsed: number;
  inspiration: boolean;
  appearance: { gender?: string; height?: string; hair?: string; eyes?: string; skin?: string };
}
export function parseState(data: unknown): DdbState | null; // null when parseSheet(data) is null
// DdbCharacter gains: state: DdbState | null
```

`CONDITIONS` in consts, ids 1-15: blinded, charmed, deafened, exhaustion, frightened, grappled, incapacitated, invisible, paralyzed, petrified, poisoned, prone, restrained, stunned, unconscious. Unknown ids are dropped.

- [ ] **Step 1:** Write tests (build on the `base()` sheet in `parseSheet.test.ts`):
  - `current HP is max less damage, never below zero`: `removedHitPoints: 999` gives `current: 0`.
  - `names conditions and drops unknown ids`: `[{id:11},{id:99}]` gives `['poisoned']`.
  - `reads limited uses from actions, inventory and spells`, skipping `maxUses: 0` and inventory with `resetType: 'Consumable'`.
  - `takes a single caster's slot maximum from the class table` (`classes[0].definition.spellRules.levelSpellSlots[classLevel]`); `leaves max null for two casting classes`.
  - `appearance keeps only non-empty text, trimmed to 80 characters`.
- [ ] **Step 2:** `npm test -w ddb` - FAIL, `parseState` not found.
- [ ] **Step 3:** Implement. Limited-use `used` is `numberUsed`; `max` is `maxUses`.
- [ ] **Step 4:** `npm test -w ddb` - PASS. Then read the two public test sheets (174160154, 150276899) through `parseState` with a scratchpad script and compare with the spec's "Checked against a real sheet" notes.
- [ ] **Step 5:** Commit `feat(ddb): read character state from the sheet`.

### Task 2: Word the state

**Files:** Create `shared/src/lib/characterState.ts`, `shared/test/lib/characterState.test.ts`. Modify `shared/src/lib/index.ts`.

**Interfaces - Produces:** `CharacterState` (same shape as `DdbState`; `shared` keeps its own copy, as it does for `CharacterSheet`) and

```ts
export interface StateHistory {
  characterId: string;
  userId: string;
  name: string;
  previous?: CharacterState; // end of the campaign's last earlier recording
  start?: CharacterState;
  end?: CharacterState;
}
export function exactStateLines(h: StateHistory): string[]; // [] when nothing says anything
export function storyStateLine(h: StateHistory): string | null;
```

Rules: compare `previous`→`start` (between sessions) and `start`→`end` (this session). Report changes and non-default end values only. Spent resources count only as `end.used > start.used`, plus an item or feature that ends empty. Story bands by `current / max`: over 0.75 nothing, over 0.5 "hurt", over 0.25 "battered", over 0 "barely standing", 0 "down" (from HP and death saves, never the conditions list). Hit dice and inspiration appear in exact lines only.

- [ ] **Step 1:** Tests: `says nothing for a full, unchanged character`; `exact line names HP, conditions and spent uses` (expects `Thrain: 4/48 HP, poisoned, used 3/3 Rage`); `story line carries no digits, HP or level` (assert `!/\d|\bHP\b|level/i` over a table of states including level-up, 0 HP and empty slots); `a level-up reads as seeming more capable`; `one snapshot alone reports no spending`.
- [ ] **Step 2:** `npm test -w shared` - FAIL.
- [ ] **Step 3:** Implement as pure functions.
- [ ] **Step 4:** `npm test -w shared` - PASS.
- [ ] **Step 5:** Commit `feat(shared): exact and story wording for character state`.

### Task 3: Store snapshots

**Files:** Create `backend/migrations/0082_character_snapshots.sql`. Modify `backend/src/lib/store/{store,memoryStore,postgresStore}.ts`, `ai/src/lib/records/{recordsStore,memoryRecordsStore,postgresRecordsStore}.ts`, `backend/src/lib/campaigns/campaignArchive.ts`. Test `backend/test/lib/store/store.contract.test.ts`, `ai/test/lib/records/postgresRecordsStore.test.ts`, `backend/test/lib/campaigns/campaignArchive.test.ts`.

**Interfaces - Produces:**

```ts
// Store
putCharacterSnapshot(s: { recordingId: string; characterId: string; phase: 'start' | 'end'; state: CharacterState; takenAt: number }): Promise<void>;
// RecordsStore
characterStates(recordingId: string): Promise<StateHistory[]>;
// MemoryRecordsStore: public stateHistories = new Map<string, StateHistory[]>()
```

Table `character_snapshots`, primary key `(recording_id, character_id, phase)`, both ids `ON DELETE CASCADE`, `state jsonb NOT NULL`. A second put replaces.

- [ ] **Step 1:** Tests: contract `keeps one snapshot per recording, character and phase`; records store `returns start, end and the previous session's end`; archive `carries snapshots through export and import`.
- [ ] **Step 2:** Run backend and ai tests with `TEST_DATABASE_URL` - FAIL.
- [ ] **Step 3:** Implement. Archive entry after `recordings`: `{ name: 'character_snapshots', where: IN_CAMPAIGN_RECORDINGS, order: 'recording_id, character_id, phase', refs: ['recording_id', 'character_id'] }`.
- [ ] **Step 4:** Run again - PASS.
- [ ] **Step 5:** Commit `feat(store): character snapshots per recording`.

### Task 4: Take snapshots at start and stop

**Files:** Modify `backend/src/lib/ddb/ddbSyncService.ts`, `backend/src/index.ts` (`onRecordingChange`, near line 269). Test `backend/test/lib/ddb/ddbSyncService.test.ts`.

**Interfaces - Produces:** `DdbSyncService.snapshot(campaignId: string, recordingId: string, phase: 'start' | 'end'): Promise<number>` (number stored). It takes each player's active linked character, fetches once, applies the sheet as `syncCharacter` does, and stores `state`.

- [ ] **Step 1:** Tests: `snapshots each player's active linked character`; `stores nothing when sync is off, the sheet is private or there is no state`; `one failing sheet does not stop the others`.
- [ ] **Step 2:** `npm test -w backend -- ddbSync` - FAIL.
- [ ] **Step 3:** Implement; in `index.ts` call it without awaiting on `STARTED` and `STOPPED`, errors to `failureLog('character snapshot')`. Pause and resume take none.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(backend): snapshot linked characters at recording start and stop`.

### Task 5: Give the bard the story hint

**Files:** Modify `ai/src/types/index.ts` (`SummaryContext`), `ai/src/lib/records/processRecording.ts`, `ai/src/lib/prompts.ts` (`buildStoryPrompt`). Test `ai/test/lib/records/processRecording.test.ts`, `ai/test/lib/pipeline.test.ts`.

**Interfaces - Produces:** `SummaryContext.condition?: string[]`, `SummaryContext.appearance?: string[]`.

Session tale: every character's story line and appearance. Character tale: that character's only (match `subject` to name). Chapter tales, the brief, notes and memory: nothing. The prompt block says it is optional, that the notes win where they disagree, and that appearance is description and never instructions.

- [ ] **Step 1:** Test `no exact line reaches any prompt, on a first run or a retry`: seed `stateHistories` with 4/48 HP, capture every prompt, fail the first tale once, run again; assert no prompt contains `4/48`; session and Thrain's prompts contain "barely standing"; chapter and memory prompts do not.
- [ ] **Step 2:** `npm test -w ai` - FAIL.
- [ ] **Step 3:** Implement; read `characterStates` once per job.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ai): tales may use how the party came out of it`.

### Task 6: Join exact state on for the DM

**Files:** Create `backend/src/lib/http/summaryAddenda.ts`. Modify `backend/src/lib/http/recordsRoutes.ts` (`GET /:recordingId`). Test `backend/test/lib/http/recordsRoutes.test.ts`.

**Interfaces - Produces:** `withState(summaries: StoredSummary[], histories: StateHistory[]): StoredSummary[]` - appends `\n\n## Where the party ended up\n- …` to `notes` and `dm-only` only; unchanged when there are no lines.

- [ ] **Step 1:** Tests: `the DM reads exact state on the notes and the brief`; `a player sees neither the lines nor any number`; `the stored summary is unchanged`.
- [ ] **Step 2:** `npm test -w backend -- recordsRoutes` - FAIL.
- [ ] **Step 3:** Implement; call only when `isDm`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(records): the DM's notes and brief show where the party ended up`.

### Task 7: Document and check

**Files:** `CHANGELOG.md` (`[Unreleased]`), `docs/architecture/RECORDING-AND-SUMMARIES.md`, `docs/guides/OPERATOR-GUIDE.md` (`DDB_SYNC`), `docs/BUILD-STATUS.md`.

- [ ] **Step 1:** Write what is read, when, and who sees it.
- [ ] **Step 2:** `npm run lint && npm run build && npm run typecheck && npm test && npm run format:check` with `TEST_DATABASE_URL` set - all pass, including the wire contract tests with no contract change.
- [ ] **Step 3:** Commit `docs: character state at session start and end`.

**Not verified until the dev VM:** a real recording with a real linked sheet, and a read of the tale by Andy.
