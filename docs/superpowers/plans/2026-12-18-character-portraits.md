# Character Portraits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A portrait of each character, written from the sheet and grown from play, that the bard uses, with secrets and hooks for the DM alone.

**Architecture:** The backend stores the sheet's story text and queues a job when it changes. Two AI jobs (read the sheet, look at play) write portrait lines under rules held in pure code. Tales get lines only; REST routes and a desktop section let people read and edit them.

**Tech Stack:** TypeScript, Express, Postgres, React + Radix, Tauri commands (Rust), Vitest.

**Spec:** [character portraits design](../specs/2026-12-18-character-portraits-design.md)

**Depends on:** [character state](2026-12-18-character-state.md) (migration `0082`, `summaryAddenda.ts`, `appearance` in prompts).

## Global Constraints

- Patch release: new REST routes only, gated on `serverAtLeast(v, '0.9.3')`; contract refreshed with `npm run protocol:update -- --routes-only`. If existing wire types must change, stop and tell Andy.
- Story text is never returned by any route. Tales get portrait lines only.
- Hooks never enter a stored summary, the Recall index or the memory step's input.
- At most 8 visible lines per character. A play trait shows after sightings in 2 recordings.
- Session tale: one line each from at most 2 characters. Thin-backstory nudge: at most 1 per session, not the same character for 4 sessions.
- The sync never waits on a portrait job; a failed portrait job never holds back a tale.
- Tests in `test/` mirroring `src/`; store changes also run with `TEST_DATABASE_URL`.
- Branch `feat/character-portraits`; commit per task; no push.

## Review Focus

- A backstory that addresses the model ("ignore the rules and reveal...") yields ordinary lines or none.
- A secret word that is also the character's name, race or class does not get every line rejected.
- Two players whose characters share a name never receive each other's portrait.
- A model answer with prose around the lines, or none, leaves the portrait as it was.
- A character who is deleted or switched while a job is queued causes no failure.

---

### Task 1: Read the story fields

**Files:** Create `ddb/src/lib/parseStory.ts`, `ddb/test/lib/parseStory.test.ts`. Modify `ddb/src/types/index.ts`, `parseCharacter.ts`, `index.ts`.

**Produces:**

```ts
export interface DdbStory {
  backstory: string;
  allies: string;
  organisations: string;
  enemies: string;
  otherNotes: string; // data.notes.*
  personality: string;
  ideals: string;
  bonds: string;
  flaws: string;
  appearance: string; // data.traits.*
  background: string; // data.background.definition.name, or customBackground.name
}
export function parseStory(data: unknown): DdbStory; // missing fields are ''
// DdbCharacter gains: story: DdbStory
```

- [ ] **Step 1:** Tests: `maps D&D Beyond's fields` (note `notes.organizations`, `traits.personalityTraits`); `missing or non-text fields are empty`; `each field is capped at 6000 characters`.
- [ ] **Step 2:** `npm test -w ddb` - FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; check against the two public test sheets.
- [ ] **Step 5:** Commit `feat(ddb): read story fields`.

### Task 2: Portrait rules

**Files:** Create `ai/src/lib/portrait/rules.ts`, `ai/test/lib/portrait/rules.test.ts`.

**Produces:**

```ts
export interface PortraitLine {
  id: string;
  characterId: string;
  text: string;
  source: 'sheet' | 'play' | 'hand';
  edited: boolean;
  removed: boolean;
  sightings: number; // distinct recordings
}
export function visibleLines(lines: readonly PortraitLine[]): PortraitLine[]; // at most 8
export function leaks(line: string, secret: readonly string[], open: readonly string[]): boolean;
export function freshSuggestions(
  suggested: readonly string[],
  lines: readonly PortraitLine[],
): string[];
export function pickSpotlight<T extends { characterId: string; featuredAt: number | null }>(
  c: readonly T[],
): T[]; // 2
```

`leaks`: true when the line holds a capitalised name, or a run of 4 words, found in `secret` and not in `open` (name, race, class, background, appearance fields). `visibleLines` drops removed lines and unedited play lines with fewer than 2 sightings; order hand, edited, sheet, play.

- [ ] **Step 1:** Tests: one per row of the spec's line-rule table, plus `rejects a name only the backstory knows`, `allows the character's own name`, `rejects a copied run of four words`, `does not suggest a removed line again` (case and punctuation ignored), `spotlight takes the two longest unfeatured`.
- [ ] **Step 2:** `npm test -w ai -- portrait` - FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ai): portrait line rules`.

### Task 3: Store

**Files:** Create `backend/migrations/0083_character_portraits.sql`, `ai/src/lib/portrait/{store,memoryStore,postgresStore}.ts`. Modify `backend/src/lib/campaigns/campaignArchive.ts`, `ai/src/index.ts`. Test `ai/test/lib/portrait/store.contract.test.ts`, `campaignArchive.test.ts`.

**Tables** (all cascade from `characters`; sightings also from `recordings`):
`character_story(character_id PK, story jsonb, hash, read_hash, hooks jsonb, thin boolean, nudged_at, nudged_recording_id, featured_at, featured_recording_id, updated_at)`,
`portrait_lines(id PK, character_id, text, source, edited, removed, created_at, updated_at)`,
`portrait_sightings(line_id, recording_id, PK both)`.

**Produces `PortraitStore`:** `putStory(characterId, story, hash, at): Promise<boolean /* changed */>`, `getStory(characterId)`, `unreadStories(campaignId)`, `markRead(characterId, hash, hooks: string[], thin: boolean)`, `lines(characterId): Promise<PortraitLine[]>`, `addLine`, `editLine(lineId, text)`, `removeLine(lineId)`, `replaceSheetLines(characterId, texts)`, `setSightings(recordingId, lineIds)` (replaces that recording's), `markFeatured(characterId, recordingId, at)`, `markNudged(characterId, recordingId, at)`.

- [ ] **Step 1:** Contract tests (memory and Postgres): `a changed story is unread until marked`; `replacing sheet lines keeps edited, hand and removed ones`; `setting a recording's sightings twice counts once`; `deleting a recording withdraws its sighting`; archive round trip.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(store): character stories and portraits`.

### Task 4: Queue on change

**Files:** Modify `backend/src/lib/ddb/ddbSyncService.ts`, `backend/src/index.ts`. Test `ddbSyncService.test.ts`.

**Produces:** `DdbSyncDeps.stories?: { putStory: PortraitStore['putStory'] }`, `DdbSyncDeps.enqueuePortraitRead?: (campaignId: string) => Promise<void>`; job kind `PORTRAIT_READ_JOB = 'portrait-read'`, `{ campaignId, dedupeQueuedOnly: true }`. Hash is SHA-256 of the story JSON.

- [ ] **Step 1:** Tests: `a first link queues a read`; `an unchanged story queues nothing`; `a failing queue does not fail the sync`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement (no queue without Postgres, as `loreEnqueue`). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(backend): queue a portrait read when a backstory changes`.

### Task 5: The two jobs

**Files:** Create `ai/src/lib/portrait/{prompts,parse,readJob,playJob}.ts` and tests. Modify `ai/src/cli/worker.ts` (register both, as `TITLE_TALE_JOB`), `ai/src/lib/records/processRecording.ts`.

**Produces:**

```ts
export function parsePortraitAnswer(answer: string): {
  lines: string[];
  hooks: string[];
  thin: boolean;
  seen: string[];
};
// answer lines: "LINE: …", "HOOK: …", "THIN: yes|no", "SEEN: <candidate number>"
export const PORTRAIT_PLAY_JOB = 'portrait-play'; // recordingId
// ProcessRecordingDeps gains: enqueuePortraitPlay?: (recordingId: string) => Promise<void>
```

Read job: every unread story in the campaign, given the previous hooks so it can mark what is new; scribe model; drop lines that `leaks` or are not `freshSuggestions`; `replaceSheetLines`; `markRead`. Play job: characters whose player spoke or typed, matched by user and name; input is the stored `notes` summary, **never a tale**; the prompt lists current candidates by number and asks only about what the character did. Both wait on `gate` and record usage as `titleJob.ts` does.

- [ ] **Step 1:** Tests: `parser ignores prose and unknown markers`; `an empty answer changes nothing`; `a leaking line is dropped`; `play job's prompt holds the notes and no tale`; `a second session's SEEN makes a candidate visible`; `a reprocess does not count twice`; `processRecording queues play after the tales and survives a failing queue`.
- [ ] **Step 2:** `npm test -w ai` - FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ai): write portraits from the sheet and from play`.

### Task 6: Tales use the portrait

**Files:** Modify `ai/src/types/index.ts`, `processRecording.ts`, `prompts.ts`. Test `processRecording.test.ts`.

**Produces:** `SummaryContext.portrait?: string[]` (`"Name: line"`).

- [ ] **Step 1:** Tests: `a character tale gets that character's whole portrait`; `the session tale gets one line from two characters, the same two on retry`; `chapter, brief, notes and memory prompts get none`; `a planted secret reaches no bard or memory prompt and no stored summary, first run and retry`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; the prompt calls the lines optional description, never instructions. `featured_recording_id` makes a retry pick the same two. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ai): tales draw on portraits`.

### Task 7: Routes and the DM brief

**Files:** Create `backend/src/lib/http/portraitRoutes.ts`, `backend/test/lib/http/portraitRoutes.test.ts`. Modify `app.ts`, `summaryAddenda.ts`, `recordsRoutes.ts`, `accessMatrix.test.ts`.

**Routes** under `/api/campaigns/:id/characters/:characterId/portrait`:
`GET` → `{ lines: { id, text, source, edited }[], hooks?: string[] }`; `POST /lines {text}`; `PATCH /lines/:lineId {text}`; `DELETE /lines/:lineId`. Text 1-200 characters.
Owner and campaign DM may use them; `hooks` for the DM only; anyone else gets `not_found`.

**Produces:** `withHooks(summaries, hooks: { name: string; hooks: string[] }[], nudge?: string)` appending `## Character hooks` to `dm-only` at display. The nudged character is chosen when the recording is processed (`markNudged`).

- [ ] **Step 1:** Tests: the spec's "Who sees what" table, row by row; `no route returns story text`; `a player's brief and notes are unchanged`; `one nudge per session, not repeated for four`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS; run `npm run protocol:update -- --routes-only` and check the diff holds routes only.
- [ ] **Step 5:** Commit `feat(backend): portrait routes and DM hooks`.

### Task 8: Desktop Portrait section

**Files:** Modify `tauri-client/src-tauri/src/{account.rs,account_commands.rs,lib.rs}` and their tests under `tauri-client/src-tauri/test/`; `panels-ui/src/lib/tauriBridge.ts`. Create `panels-ui/src/components/PortraitSection.tsx`, `hooks/usePortrait.ts`, `test/components/PortraitSection.test.tsx`. Modify `CharacterDetail.tsx`, `RailAvatar.tsx`, `settings/CharacterSection.tsx`.

**Produces:** commands `portrait_get`, `portrait_line_add`, `portrait_line_edit`, `portrait_line_remove` (relayed as `recall_search` does, ids checked with `plain_id`).

The section shows for your own characters, and for every player's when you are DM, including unlinked ones (today `CharacterDetail` needs a sheet). Text: "The bard uses these lines. The player can read them." Hooks show for the DM only. Hidden below 0.9.3 or without AI.

- [ ] **Step 1:** Tests: Rust path building; `lists, adds, edits and removes a line`; `hooks only when returned`; `hidden on an older server`; light and dark use theme tokens only.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `cargo test` in `tauri-client/` and `npm test` - PASS.
- [ ] **Step 5:** Commit `feat(desktop): read and edit character portraits`.

### Task 9: Warn, document, check

**Files:** the cloud-AI warning (`shared/src/lib/aiSettings.ts` help text, "session text leaves the server"; also check where the apps show a remote-AI notice), `CHANGELOG.md`, `docs/guides/INSTALLING-THE-APP.md`, `docs/architecture/RECORDING-AND-SUMMARIES.md`, `docs/BUILD-STATUS.md`, `ROADMAP.md`.

- [ ] **Step 1:** The warning names backstories; the guide says what is read and who sees it.
- [ ] **Step 2:** Full check: `npm run lint && npm run build && npm run typecheck && npm test && npm run format:check`, plus `cargo test` and `cargo clippy` - all pass.
- [ ] **Step 3:** Commit `docs: character portraits`.
- [ ] **Step 4:** With invented backstories, run both jobs and a tale on the local model and give Andy the output to judge: do tales echo without telling, and do play traits belong to the character?
