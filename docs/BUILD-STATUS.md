# Build Status

Where the build actually stands, so the next session (or the next machine) can pick up without re-deriving it. Kept deliberately honest: **"built" is not "verified".** Update this file in the same change as the work it describes; the plan itself is in [ROADMAP.md](../ROADMAP.md) and the live threads in [.claude/intent.md](../.claude/intent.md).

- **As of:** 2026-12-18 · **Latest release:** 0.9.2 (protocol 7), prepared 2026-12-18 and a draft until published (0.9.0 was tagged 2026-12-16; the `.deb` self-update was tried on Ubuntu (dev.4 to dev.5), the `.rpm` one has never run) · **Next:** 0.9.3, character state in session records · **Branch:** `main`
- **The sections below are a dated log, newest first.** Each says what was built and what has really run. The one-page summary is the [stocktake](#stocktake-2026-11-21-what-is-built-and-what-is-not-yet-proven) straight after this section; the work that closes its gaps is [quality validation (0.6)](tracker/0.6-QUALITY-VALIDATION.md). Older sections still describe 2026-11-10 and earlier, when the build was on a Windows machine away from the dev box and much was marked **UNVERIFIED**; where a later section says it was verified, that wins.

## 0.9.6: links from your notes (2026-12-25)

- **Built and tested with stand-in models:** a link pass after each Lore Import build and from **Find links**; a link is
  kept only if the words the model quotes are in the material and both names are there; a link with no session on it
  stays out of player-facing writing; a deleted link is remembered. Design and plan in `docs/superpowers/`.
- **Not verified:** how many links a real local model finds on real notes, and how many are wrong; how long a large
  import takes on the server; the button seen running in the app.

## 0.9.5: the memory map (2026-12-23)

- **Built and unit-tested:** the graph from `GET gm/glossary`, the `d3-force` layout, view and canvas drawing, the panel with find, kind filters, focus card and timeline, and the `map` window with its button and `/campaign map`.
- **Not verified:** in the running app at all (light and dark, pan, zoom, clicking a dot); with a real campaign's few hundred entries.
- **Known limits:** read-only; no place zoom (the server sends no parent places); a link's first session is not known, so it appears once both ends have.

## 0.9.5: hotkeys and Wayland (2026-12-23)

- **Built and unit-tested:** bindings saved in `hotkeys.json`, push-to-talk that restores the mute it found, registration from the bindings, the Wayland portal (`ashpd` 0.13) with its own desktop entry, the Hotkeys tab. Press and release are read from one ordered signal stream.
- **Verified with a throwaway program on GNOME 50.1:** the portal binds, reports press and release, and remembers the keys.
- **Tried by Andy on GNOME Wayland (2026-12-23):** the global keys and push-to-talk, all good except the panel key, which nothing listened to; it now shows or hides the main window (retested, works). The Open settings button, its spinner and Enter in the connect box also work. The Help and Hang Up keys, added after, also work (2026-12-23).
- **Not verified:** Windows and macOS (release events in particular); KDE.
- **Fixed after `v0.9.5-dev.2`:** on Linux, switching campaign panicked and left the app showing no server, because `ashpd`'s `tokio` feature also switched zbus to tokio and the keychain's blocking calls cannot run that way. `ashpd` now uses `async-io`; a unit test guards it. The switch and the global keys need trying again in the app.

## 0.9.4: LiveKit 1.14.1 and smaller pictures (2026-12-21)

- **Built and unit-tested:** the preview and size-cap tools (`backend/src/lib/media/handoutPreview.ts`), the preview route with the original's access rules, previews made on save and lazily for old pictures, cleanup of previews on every delete and in the orphan sweeper, avatars resized to 256 px, the desktop list and the phone app using previews with a fall-back, and the LiveKit 1.14.1 pins (compose and native installer). Backend tests pass on the in-memory store and on Postgres.
- **Built after `v0.9.4-dev.2`:** a log time zone. `setup.sh` writes `VTT_TZ` into `.env`, and Compose passes it, with the host's zone data, to Valkey, LiveKit, Egress, Whisper, Ollama, Caddy and cloudflared. Postgres, the backend and the worker stay on UTC. Compose script tests pass.
- **Verified on the dev server (2026-12-22):** `v0.9.4-dev.2` starts and is healthy; a real call on LiveKit 1.14.1 recorded correctly (one speaker track, checked by log and audio). With the new `compose.yml` copied over, the six running services log in the set time zone.
- **Tested by Andy (reported 2026-12-22):** a recording with two speakers; previews on a phone; a large map opened at full size; an older picture's preview on first view; a new avatar; the desktop app against a server without previews; the server-down screen; the new Ollama and Whisper versions.
- **Not verified:** cloudflared 2026.12.2 (not running on the dev server); the CUDA, no-AVX and native Whisper 1.9.6 builds.
- **Known limits:** pictures that arrive by campaign import or Lore Import are not capped at 4096 px when saved, and get their preview on first view. The desktop app tries a preview and falls back to the full picture, where the design said it would check the server's version first.

## 0.9.3 release (2026-12-20)

Full check passed locally on the release commit: build, tests (with Postgres), lint, typecheck, format, Rust tests,
clippy, rustfmt and the Compose script tests. Dev builds `-dev.1` and `-dev.2` were deployed on the dev server and were
healthy. The release moves Valkey to 9.1.5, which has not run on a server. No real session and no outage has been run.

## 0.9.3: character portraits (2026-12-18)

Built on `feat/character-portraits` (stacked on `feat/character-state`); unit and Postgres tests only.

- **Not verified:** the portrait screens in the running app (light and dark), a real linked sheet through to a tale,
  and how good the lines are from a real model on real play.
- **Known limits:** a backstory word that is also written in lower case elsewhere in it is not treated as a secret name;
  look-alike letters from other alphabets are not folded; a player with two characters of the same name may see the
  other one's portrait in the popup.

## 0.9.3: showing that the server is down (2026-12-19)

Unit tests only ([design](superpowers/specs/2026-12-19-server-offline-state-design.md)).

- **Verified by Andy, 2026-12-20, on the desktop app against a real outage:** the message appears and recovery
  works. Afterwards the banner got an icon and two lines, and the top bar, mute button and status pill are switched
  off while it shows, and the tray menu keeps only Show and Quit, and the push-to-talk, unmute, aside and Recall keys do nothing. Muting always works, from the button, the tray and the key (unit tests only).
- **Not verified:** the phone app in a real outage, the look in light and dark, the return to voice afterwards, and
  starting the desktop app while the server is down. The Stream Deck actions are not switched off.
- Other server actions (handouts, loot, history) are not disabled; they fail with their own error.

## 0.9.3: character state at start and stop (2026-12-18)

Built on `feat/character-state`; readings every 5 minutes during a recording added 2026-12-19. Unit and Postgres tests only.

- **Not verified:** a real recording with a real linked sheet, and a read of a tale that had the hint.
- **Unconfirmed:** condition ids other than 1, 3, 6 and 15; two spell-casting classes report slots used with no maximum.
- Checked on a real Warlock sheet (2026-12-19): the pact-slot maximum at level 5 is read correctly. A spent count
  above zero has not been seen from a real sheet.
- The 5-minute timer has not run against a real recording.
- If no reading is made at the stop (a server restart, an unreachable sheet), the last one taken during the
  recording stands in.

## 0.9.2 release (2026-12-18)

**Built and checked:** everything in the 0.9.2 section of the changelog, with the full lint, build, typecheck and test run green (backend 1562, ai 1000, web 472, panels-ui 956 and the rest).
**Run for real:** dev.1 to dev.4 on the dev server, including one Lore Import of a 30 KB adventure and the AppImage on a clean Ubuntu 24.04 (no libfuse2 needed, 2026-12-18).
**Checked only locally, not in a second server run:** the fixes made after dev.4 (handouts read from the DM's own headings, quoted anchors, shouted names, the notes-only second question): the model's real answers for that file were re-run by hand and the cuts counted (nine handouts found, eight kept).
**Not verified:** the phone review on a real phone, the Stream Deck status and chat keys on a real deck, `vtt-admin connections` against real voice traffic.

## Connection diagnostics (0.9.x, 2026-12-18)

`vtt-admin connections [--hours N] [--campaign <id>] [--user <email>]`. **Built:** migration 0080 (`connection_log`, deleted with the account or campaign), the hub writing link samples (one per player per 30 s, every bad one) and online, offline, voice-in and voice-out events through `ConnectionLog`, a daily prune at 7 days in `RowPruner`, the summary table and the per-person timeline. No wire change, no new route: the CLI reads the database. **Tested:** the throttle, event de-duplication, both stores (the Postgres one on real Postgres, with the cascade), the hub calls, the summary and timeline maths, and the command. **Not verified:** on a real server with real players; that the numbers read sensibly against a real bad connection; what the log costs in rows over 7 days at a full table (a rough count: 2 samples a minute per voice player, 3 000 rows a day each).

## Lore Import review in stages (0.9.2, 2026-12-17)

Built and unit tested (design: [2026-12-17-lore-review-stages-design.md](superpowers/specs/2026-12-17-lore-review-stages-design.md),
plan: [2026-12-17-0.9.2-lore-review-stages.md](superpowers/plans/2026-12-17-0.9.2-lore-review-stages.md), step 1 only):
`loreStages` and `noteView` in `shared`; the stepper, the Notes view of the whole note and the Loot batch on the desktop
and on the phone; Accept and Decline wording (the wire answer is still `skip`); the build leaves out handouts and loot
the campaign already holds (Postgres tested). **No wire change.**

**Not yet verified:** how it looks and feels in the real desktop app and on a real phone; a real build through the new
stages; whether the held-content match is too strict or too loose on a real campaign.

**Not in this step (design step 2, needs a wire change):** the summary in the Builds list, Edit before accept, per-change
Notes answers, memory matching with automatic updates, and the Whispers stage (needs the prepared-whispers shelf).

## Lore Import in the web app (0.9.1-dev.2, 2026-12-17)

Built and tested: the page, recording, review and the checked notes save. Tried in Chromium against a local server at
phone and desktop sizes (with a synthetic microphone; the resulting WebM was decoded by the worker's own code). ffmpeg
tests cover Chrome's Opus in WebM and Safari's AAC in a fragmented MP4.

**Not yet verified:** a real iPhone and a real Android phone, including what each does when the screen locks
mid-recording, and a recording through real Whisper.

## Lore Import: archive, email and the handout fix (0.9.1, 2026-12-17)

Built and unit/route tested on memory and Postgres (migration 0078; design:
[2026-12-17-lore-archive-and-email-design.md](superpowers/specs/2026-12-17-lore-archive-and-email-design.md)):
archiving of built, reviewed sources, Restore, Move to Notes, the daily sweep, and the one-per-build email. Handouts are
now cut inside the piece the model saw and stop at the next heading or rule. **Not yet run on the dev VM or against
real mail** (the email, the 30-day sweep and Move to Notes have only run against test doubles), and the handout fix has
not been tried on a real model: rebuild TheEmberVault to see it.

Builds are now a kept list (migration 0079; Andy 2026-12-17): the worker records which sources each build read and tags
its suggestions with the build; `GET …/lore/archive` returns the builds (with how many suggestions still wait from each)
plus archived files no build lists, and `DELETE …/lore/builds/:id` cancels or deletes one, removing its waiting
suggestions and sending its files back to the Build screen. The web app and the desktop tray both have a Builds button.
Tested: store contract (memory and Postgres), service, routes, the worker's cancel path (before the job begins, while it
reads, at commit), web and desktop components. **Not verified:** cancelling mid-read on the dev VM (the model call in
flight finishes, then the worker stops), and builds from before 0079 (only each campaign's latest build is kept, with no
files listed).

## 0.9.1 in progress (2026-12-16)

Built and passing the full suite locally (Postgres included), **not yet run in the real app**: more `--action`s for a
Stream Deck, and all of Lore Import (sources, Word and PDF, pictures, narration by file or the Record button, Build,
review of notes, memory, contradictions, handouts and loot, Recall over sources, and the AI-without-recording install).

**The jumble on a real local model** (`ai/test/fixtures/lore/jumble/`, six short sources, `qwen3.5:4b` on the dev
laptop's Ollama): **23 of 23 planted facts found, nothing from the must-not-invent list, 9 memory entries saved (all
right) and the doubtful names asked about, about 2 minutes.** The first run found two things scripted answers had not:
the model leaves fields out of `ENTRY` lines (every entry was being dropped), and Ollama sometimes aborts an answer for
repeating itself (which failed the whole Build). Both are fixed. It is a small, clean fixture: a DM's real folder will
do worse.

Needs checking by hand on a dev build: the Notes tab with Lore Import in the real app; **Record** on real hardware; a
narration through the real Whisper; `get.sh --ai` on a fresh VM; and the new tray icons and deck actions.

## How to check the repo is healthy

```bash
npm install
npm run lint && npm run build && npm run typecheck && npm test && npm run format:check
cd tauri-client && cargo fmt --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

Last full TypeScript run (2026-12-03, on 0.7.1): backend 1041 passed (27 skipped: they need Postgres; the 0.7.0 run on a real Postgres 18 was 1048), ai 423 (16 skipped), shared 182, ui-kit 102, ddb 21, status 7, panels-ui 537, web 314; typecheck, lint and Prettier clean.

**Observed by Andy 2026-11-20:** with the microphone and speakers side by side, a scene's sound is briefly picked up by the DM's microphone, and the echo canceller learns to remove it after a short time. Worth watching in the audio measurements (storytelling (0.6.2)): feeding the soundboard to the canceller as a reference from the first sample would shorten it.

## 2026-12-12 to 12-13: the 10x stress run on the VM (0.8.4-dev.2, gaming-PC GPU)

`next --all --length 10 --target vm` on a fresh throwaway campaign: the eight staged sessions padded to 2,300 to 23,000
words, Whisper skipped, the LLM on the gaming PC's GTX 1080 (`ministral-3:8b`, then `qwen3.5:9b` and `llama3.1:8b`, 16k
window). **All eight jobs finished first time, none failed or retried.**

| Session | Words  | Minutes | Caught (running total) | Missed | Invented |
| ------- | ------ | ------- | ---------------------- | ------ | -------- |
| 1       | 23,009 | 119     | 1                      | 1      | 0        |
| 2       | 22,511 | 118     | 2                      | 2      | 0        |
| 3       | 16,631 | 93      | 4                      | 1      | 2        |
| 4       | 13,443 | 95      | 5                      | 1      | 1        |
| 5       | 13,789 | 77      | 10                     | 1      | 1        |
| 6       | 14,308 | 94      | 15                     | 1      | 1        |
| 7       | 2,306  | 24      | 15                     | 1      | 1        |
| 8       | 14,604 | 87      | 18                     | 2      | 1        |

**Final: 18 caught, 2 missed, 0 wrong, 0 leaked, 1 invented, 6 for you to judge** (the local 10x run in 0.8.3: 17
caught). Repairs over the run: 10 model moves, 145 ungrounded and 36 unreadable answers, 4 retired, 1 split; no aborts
(the 0.8.3 local run had 90). About 12 hours in all, about twice the local run's 5.

- **Missed `p1-key`** (the cracked brass key), as in every run so far.
- **Missed `p8-fee`, but the fix works.** Hesper Doyle is the DM's own entry, and her fee ("offered 100g for Thessaly's
  name, 400g for _Tallow Ledger_") now waits as her suggested update (`pending_gist`) for the DM to accept. The
  scorer reads only accepted gists, so it counts this as missed. **To do:** the scorer should count a suggested update.
- **Invented:** the session title "The Weeping Ledger". An earlier "Pen Hollow" flag went away; that name is in the
  misheard script itself.
- **Why it was slower:** `ministral-3:8b` at a 16k window did not fit the GTX 1080 (25 of 35 layers on the GPU; its
  KV cache is 2.1 GB), and the local run used `qwen3.5:9b` with a smaller window. In session 2 the notes took 77
  minutes, the tales 34 and memory with connections about 7. Model swaps between writer and reviewer cost about 3%
  (3 to 10 s a load). Written up as the [AI tuning guide](guides/AI-TUNING.md). **Since then:** the gaming PC runs
  `OLLAMA_KV_CACHE_TYPE=q8_0`; not yet timed.
- **Not covered:** moments in the tale were not scored (the scorer has no check for them); read the tales by eye.

## 2026-12-16: 0.9.0 Plan 1, the foundation (built and unit-tested; never run at a real table)

Built, on protocol 7 (`PROTOCOL_VERSION` 7, contract regenerated), as the first of five plans: `features` on
`/api/version` and `useServerFeatures`; handout read marks and the unread count (both apps; a dot, 2 s to read, a badge on
the Handouts button and the phone tab); the welcome whisper and the one welcome handout (server, desktop Manage tab,
phone menu screen); and premade loot with `/loot prep` and `/loot drop` and a Prepared shelf (desktop Loot panel and the
phone's Loot tab). Migrations 0072 to 0074.

**What has run:** the backend suite on a real Postgres (1383 passed, 12 skipped) and in memory (1341 passed, 49 skipped),
panels-ui 794, web 397, ui-kit 121; typecheck, lint and Prettier clean. **Not run:** any of it by a person, on a real
table, on a phone, or against the VM; the new Rust bits (`server_info`, `VersionCheck.features`) were compiled in the
workspace check but their effect was not seen. Not built (still in the frozen inventory): rows 2 and 7 to 17.

## 2026-12-15: session titles, a phone on its side, a faster search model, one History list (built; not yet run on a real session)

[Design](superpowers/specs/2026-12-15-0.8.5-finish-design.md). A session tale with no heading is named by a short call of
its own, and `vtt-admin recording title` does the same for sessions already processed (a `title-tale` job, then the
session is indexed again). Unit-tested with fakes; **not yet run against a real model or on the VM**. The phone app's
landscape layout was seen in headless Chromium against a seeded scratch server at 844x390, 667x375, 700x330 and
844x200 (keyboard up), light and dark, with 390x844 and 1000x800 unchanged: the chat went to 206 of 330 px at 700x330.
**Not yet seen on a real phone.**

`ai.recall.model` now defaults to `snowflake-arctic-embed:xs` (nomic stays an option) ([numbers](superpowers/specs/2026-12-15-0.8.5-finish-design.md#result-2026-12-15):
10 times faster to index, the same score as nomic through Recall's search). Measured with the spike's fixtures; **the
switch itself (pull, re-index, search) has not been run on a server.**

## 2026-12-14: the notes pass checkpoints each piece (built and unit-tested)

From item 6 of [the outside review](superpowers/specs/2026-12-14-review-triage.md), added to 0.8.5 at Andy's ask the
same day ([design](superpowers/specs/2026-12-14-0.8.5-notes-checkpoints-design.md)). `ai` and one migration; no wire
change. `npm test -w @vtt-chat-app/ai` (733 passed, 43 skipped — the Postgres contract file needs a database),
typecheck, lint and Prettier clean. **Not run on a crashed real session.**

- **The hole.** `takeNotes` read a stretch's transcript piece by piece and kept the pieces in memory; for a session with
  no pause and no scene there was no checkpoint at all, so a job that died at hour five re-read the whole transcript.
- **The fix.** `notes_chunk_cache` (migration `0071`) stores each piece's notes as it is read, keyed by recording, note
  unit and piece, with a hash of the piece's text. A resume trusts a saved piece only when its hash still matches; a
  retranscribed recording misses and re-reads. Every `recording reprocess`, with or without `--retranscribe`, clears
  both scratch caches: it is asked for so that today's model and prompts read the transcript again. Retries and
  `jobs retry` / `jobs restart` keep them and resume.
- **Not changed.** The chapter cache still holds each finished chapter, so a resume does not re-condense it; a
  checkpoint write that fails is swallowed rather than failing a job that has already read the piece; and mid-job
  ladder drift stays the documented rough edge.
- **Checked again 2026-12-15, on Postgres.** CI runs without `TEST_DATABASE_URL`, so two failures had shipped in
  0.8.5-dev.1: the new table was missing from the campaign export's left-out list, and the Postgres test for the saved
  pieces could not run. Both fixed, with three faults found reading the code: a reprocess reused the saved notes; a
  memory save that failed and could not then be checked was logged as saved, with no retry; and the "answered by" line
  replaced the job's progress in `jobs show`. ai 828 and backend 1329 passed on Postgres.
  CI now starts that Postgres and runs `npm test` against it.

## 2026-12-14: Stage 16's checklist audited against the code (docs and markers only)

Before 0.8.5 started, every bullet in [Stage 16](tracker/0.8-PROTOCOL-6.md) that was not
🟢 was checked against the code rather than taken on trust. Three of the four had already shipped and the markers were
stale; nothing needed building. The suites that carry each claim were run again on the audit: the AI pipeline and the
ranked package (102 passed; 28 skipped — the Postgres contract file needs a database), the backend's Recall marks route
(5 passed), and the panels' `/npc` suggestions (18 passed).

- **Recalling a fact makes it memory** — 🟡 → 🟢. The Recall panel's marks are recorded by `POST /recall/marks`
  (`backend/src/lib/http/recallRoutes.ts`), and the next processing job reads them
  (`ai/src/lib/records/processRecording.ts:408`), offers the opened passage to the memory step, and promotes them after
  `saveMemory` (`:538`), bumping `times_recalled` per opening. A failed memory step leaves the marks for the next
  session. Covered in `processRecording.test.ts` (memory store) and `postgresRecordsStore.test.ts` (promotion SQL).
- **Campaign memory, grown** — 🟡 → 🟢. The glossary route serves the DM's terms and memory as one list
  (`shared/src/types/glossary.ts`; `backend/src/lib/http/gmNotesRoutes.ts:103`), `buildMemoryPackage`
  (`ai/src/lib/memoryPackage.ts`) ranks and budgets what the tale, the brief and the memory call receive, and DM-owned
  entries keep their own aliases and gist (`ai/src/lib/memory.ts:338-339`, `postgresRecordsStore.ts:675-679`). The
  roadmap said "every AI call"; the code gives the scribe the names only, on purpose (`ai/src/types/index.ts:81-85`),
  so that line was corrected.
- **Glossary suggestions from memory; `/npc` from the people met** — ⚪ → 🟢. `campaignVocabulary` adds learned
  entries seen in two sessions or opened in Recall once, at rank 0.5 (`postgresRecordsStore.ts:520-541`), and the
  composer merges the campaign's approved people into the DM's `/npc` list (`Composer.tsx:79-100`).
- **Memory in the glossary and the lore pipeline (Step H)** — stays 🟡 and is now the only feature open in the stage.
  The store, routes and the apply/keep path exist, but nothing calls `setProposals`, there is no `import-lore` job, and
  there is no desktop screen, so a text or audio import waits `queued` forever (`backend/src/lib/lore/`). That is the
  0.8.5 build.

## 2026-12-14: four fixes from the outside review (built and unit-tested)

From [the review triage](superpowers/specs/2026-12-14-review-triage.md). All in `ai/`, no wire change. `npm test -w
@vtt-chat-app/ai` (729 passed), typecheck, lint and Prettier clean. **Not run on a real session, the VM or a remote
backend.**

- **The Game Master's name** comes from the campaign's DM row (`campaignDm`) instead of from whoever spoke first and
  was not a player. A DM whose first line was `/npc` had the character's name treated as the Game Master, and the tale
  prompts then said that name could never appear in the tale. A campaign with no DM row keeps the old guess.
- **The shortening pass** (`fitNotes`) takes the scribe's repair ladder, so a model that keeps refusing the recap no
  longer fails the session on its own while the operator's other models sit idle. A ladder that exhausts every rung
  still clips the notes by code, exactly as before.
- **The memory step** is asked twice before it is given up on (`MEMORY_STEP_ATTEMPTS`), and a failure after
  `saveMemory` no longer reports the session's memory as lost: the entries were stored, only the Recall marks were
  left behind. Still never a reason to fail the job.
- **The worker log** says `answered by <model>` for every accepted ladder call, so which model wrote a chunk can be
  found in `docker compose logs worker`. The job's stored `models` list is unchanged; per-call provenance in the
  database is still not built.

## 0.8.4, released 2026-12-13: second review fixes (built and tested in the cloud, Postgres included; not run on the VM)

From the second 2026-12-12 review (leaks, slow screens, silent failures, slow queries, two tables recording at once;
report in the project files, `reviews/2026-12-12-second-pass-review.md`). The TypeScript suites, **including the
Postgres contract tests** (a pgvector 0.8 container in the cloud session), lint, typecheck and format pass. No Rust
changed. Fixed:

- **Capture work piling up behind a slow LiveKit.** The 5 s timer queues at most one check per table and one retry per
  stop; a stop runs in its own queue (a table's next recording never waits for it); retries don't wait again; a file
  still "active" 30 min after the stop is given up on and logged. Stop and pause also sweep LiveKit for this
  recording's files the backend never heard back about. **Tested:** `capture.test.ts` ("timer ticks", and four new
  stop tests). **Not yet:** a real LiveKit made slow.
- **Egress refusing starts with two tables.** `cpu_cost.track_cpu_cost: 0.1` in the Compose Egress config (was 0.5 by
  default); one refused start no longer aborts the rest of that tick; someone who heard the cue but isn't captured
  after 60 s gets a chat notice. **Tested:** unit test for the per-track retry and the notice. **Not yet:** two tables on
  the VM; check Egress logs for "not enough cpu".
- **DB pool with no limits.** Server pool: 20 connections, 10 s to get one, 60 s per statement, 60 s idle in
  transaction (migrations lift the statement limit). Worker: the connection and idle limits. **Not yet:** a slow
  database under load.
- **History list N+1.** `listSummaryHeads` / `countTrackAudio` (two queries for the whole list, 400-character openings),
  used by the list, search and the digest. Panels coalesce live-event refreshes (1.5 s) and fetch nothing while hidden
  (`refreshGate.ts`); the unread badge listens to `recording.status` only. **Tested:** Postgres store tests,
  `refreshGate.test.ts`, the existing route tests.
- **Handout pictures.** LRU of 12 per window; list pictures load when scrolled into view (`useInView`) and keep only a
  480 px JPEG copy made in the panel (`handoutThumbnail`, 64 kept). **Tested:** `handoutPicture.test.ts`. **Not yet:**
  seen in the app. The full file still crosses the network and IPC once per list picture; a server-made preview would
  avoid that but needs an image tool in the backend and an API addition: planned for 0.9.x (ROADMAP).
- **Session detail** reads only the start/pause/resume/stop markers unless the viewer has a chapter summary to name
  (`listRecordingEvents(id, only)`). **Tested:** route tests.
- **Processing that fails for good** now notifies the DM (`summary.failed`, not for an operator cancel). **Tested:**
  handler and Postgres tests.
- **Recall.** Meaning search runs with `hnsw.iterative_scan = relaxed_order`; a re-index reuses stored vectors for
  unchanged text (`knownEmbeddings`). **Tested:** `indexJob.test.ts`, Postgres passage-store tests. The planner chose
  an exact scan for the test's small table, so the iterative-scan test guards the result, not the plan.
- **Smaller items.** Whispers on reconnect read as whispers (`listChat` `whispersOnly`, contract test); the
  tables-at-once cap is checked inside `RecordingState.start` (race test); background tasks log failures hourly
  (`failureLog.test.ts`); `jobs` indexes on `recording_id` and `campaign_id` (migration 0070); the session recheck
  carries on past one failure; link-stats DM ids cached 30 s per table.

## 0.8.4, released 2026-12-13: 24/7 fixes from the code review (built and unit-tested; not run on the VM; Rust not compiled)

From the 2026-12-12 review of the whole codebase for a server left running (report in the project files,
`reviews/2026-12-12-24x7-review.md`). Fixed:

- **Players dropping out of long recordings.** Capture was gated on the start cue's 30-minute acknowledgement, so after
  a pause and resume, an aside's end or a voice reconnect past 30 minutes, nobody was captured again. Capture now asks
  whether the player heard this recording's cue at all (`AckStore.heard`). **Tested:** reproduced first (3 failing tests
  in `capture.test.ts`), then fixed; `ackStore.test.ts`. **Not yet:** a real session with a break past 30 minutes.
- **Recording state was held in memory only, and a restart ended the recording.** Each change is now saved
  (`recordings` + `recording_events`) before it is announced, and undone if the save fails; who heard the cue is saved in
  `recording_consents` (migration 0069). On startup a recording carries on only if every egress kept writing; otherwise
  it comes back paused with a chat notice, and a stop cut short is finished. **Tested:** `capture.test.ts` ("after a
  restart › from the saved state", 6 tests; "stopping, failure-safe"), `recordingState.test.ts`,
  `recordingPersist.test.ts`, `ackStore.test.ts`. **Not yet:** the Postgres contract tests (no database in the cloud
  session), and a drill with a real LiveKit, Egress and `kill -9` of the backend (`restart-drill.sh` drills the close path).
- **Stopping was not failure-safe.** All files end in parallel, each is registered only once saved, and the stop is
  retried every 5 s (and after a restart) until complete. **Tested:** unit tests with LiveKit failing then answering.
- **Sign-in per address** (60 in 15 min across any accounts), **ffmpeg and whisper-cli time limits and cancel**, and
  Whisper windows cut with `-ss` before `-i` (same first sample, about 150× faster on a 1 h file). **Tested:** http test,
  `ai/test/lib/tool.test.ts` (with real ffmpeg).
- **Tables that only grew.** `RowPruner` runs daily from the backend (sessions 90 days, magic links 7, read notifications
  90, finished jobs 30; never a session the offline limit still accepts) and `last_seen_at` is written at most once a
  minute. **Tested:** `rowPruner.test.ts`, domain tests (memory store). **Not yet:** the Postgres `DELETE`s against a real
  database.
- **No scheduled backups.** `--keep N`, `--schedule daily|weekly|off` (cron file + journal), `.partial` until complete.
  **Tested:** `infra/backup-native.test.sh` (stand-in `pg_dump`, now in CI) and the cron file written and removed here.
  **Not yet:** a scheduled run on the VM.
- **Smaller items.** Roster built once (members read in parallel); session detail keeps its chapter plan
  (`chapterCache.test.ts`); uploads ask DM-only before reading the body and handout/GM-notes files stream from disk
  (`handoutRoutes.test.ts`, `mediaStorage.test.ts`); Valkey errors logged once a minute (`valkeyLog.test.ts`); a minimised
  window counts as hidden (`pageVisibility.test.ts`; **not yet** seen on Windows/WebView2).
- **Rust lock poisoning.** All 111 `.lock().unwrap()` in `src-tauri` and `rust-livekit` recover the guard instead
  (`unwrap_or_else(|e| e.into_inner())`, the audio engine's existing idiom). **Not compiled** in the cloud session
  (webrtc-sys): needs `cargo build`, clippy and `cargo test` on the dev PC.
- **A dropped database connection crashed the backend and the worker** (no `'error'` listener on `pg.Pool`, and three
  uncaught promises). Both pools log and reconnect, the worker's lock connection stops the worker cleanly, and an
  unhandled rejection is logged instead of exiting. **Tested:** unit tests that emit the error. **Not yet:** restarting
  Postgres under a running stack.
- **Docker logs grew forever.** Every Compose service uses the rotated `local` driver (5 × 20 MB). **Checked:**
  `docker compose config` and `setup.test.sh`'s new check. **Not yet:** applied on the VM.
- **Chat redrew every line on any mute or presence change.** The chat now selects only names, roles and pictures.
  **Tested:** a hook test that fails with the old selector.

## 0.8.4, released 2026-12-13: links to earlier sessions in the DM brief (built and unit-tested; not run on the VM)

The DM brief ends with a "From earlier sessions" section, built from campaign memory with no model call
(`ai/src/lib/earlierLinks.ts`, wired in by `ai/src/lib/records/briefLinks.ts` after the memory step). It lists, at most 8,
the entries tonight's stored notes name that an earlier session met (a return after a gap first, then the rarely seen,
then the notes' order), each with its first-met date, its gist from before tonight and up to two links, new ones marked.
**Tested:** 11 unit tests and 2 job tests (the section is added with no extra model call; nothing is added when memory
knows nothing). **Not yet:** run on the VM or read by Andy on a real campaign; the first-met date is the recording's start
in UTC.

## 0.8.4, released 2026-12-13: richer voice (heard once; sounds good, with a slight echo/hall quality to chase)

Andy asked for voice "as rich as Discord or better" before a test session (2026-12-11). Built: every published track at 128 kbps (microphone, soundboard, character-voice track), Opus DTX off, and a windowed-sinc resampler in place of linear interpolation at the mixer engine's device edges. Detail: [AUDIO-MIXER.md](architecture/AUDIO-MIXER.md#bitrate-dtx-and-resampling-084). Client only, no wire change. **Unit-tested (dev PC, 2026-12-11):** `cargo test -p rust-livekit` 139 passed, clippy and fmt clean. The resampler: level flat to 17 kHz, aliasing removed, a fixed 0.4 ms delay, chunk sizes, a steady level, and each block comes out whole (a first version held back its look-ahead, which made the speakers pull an extra block and restart a stream's pre-roll; caught by the 44.1 kHz duplex test, fixed). **Not verified:** that it sounds richer on real headsets, that 128 kbps reaches the receiver (check the track's bitrate in a call), a 44.1 kHz headset on the new resampler, and the remaining linear paths (platform engine's character-voice capture, the DM's soundboard monitor), which are unchanged.

**Thin voice (2026-12-11, same release).** Measured with `examples/voice_spectrum.rs` on the dev PC (synthetic voice): the default chain cut 8 to 15 dB at 8 to 10 kHz and 20 to 35 dB above 14 kHz, mostly WebRTC's echo canceller running at 32 kHz inside. Built: **I use headphones** (echo cancelling off, our own 80 Hz high-pass), Natural and Broadcast a little brighter, and the **Light** filter's 10 ms comb fixed. Detail: [AUDIO-MIXER.md](architecture/AUDIO-MIXER.md#thin-voice-what-the-chain-takes-away-and-headphones-084). **Unit-tested:** a 16 kHz tone passes with headphones and is cut with echo cancelling, the high-pass takes out 30 Hz and leaves 300 Hz, Light's blend is in step (failed before the fix), the presets' shapes, the setting's default and round trip, and the Settings switch. **Not heard** on real headsets; the table's measurement used a synthetic voice.

**First listen (Andy, 2026-12-13, 0.8.4):** "sounds good", but with a slight **echo/hall** quality rather than the depth hoped for. Heard in the **voice test**, so there is no network and no echo path (the microphone is closed while the clip plays): it is the capture chain's treatment of the room. Not yet pinned to a cause. Ruled out by measurement: (1) the new resampler's frequency response, per fractional phase (a step of 147/160 means 160 phases at 44.1 ↔ 48 kHz), is flat to 0.000 dB to 16 kHz and -0.04 dB at 17 kHz with a constant 0.4 ms linear-phase delay, so it adds no comb and no ripple; (2) no stage lifts the decay after a syllable by more than 2 dB, and a livelier room makes the chain take the tail away rather than add it ([AUDIO-MIXER.md](architecture/AUDIO-MIXER.md#room-and-the-tail-between-words-084-listening)). The leading explanation is the **band above 12 kHz** that headphones mode restores (down 18 to 35 dB before): air and hiss in a close-mic recording read as space, and the presets' upper shelf adds a little (Natural +1.1 dB of tail, Broadcast +1.8). Next: the same voice test with **I use headphones** on and off — if the hall goes with echo cancelling back on it is that band, and the fix is tone-shaping rather than a gate.

**Follow-up (Andy, 2026-12-13):** headphones **on** with a **Natural** tone and **Broadcast** playback was the richest; **Broadcast** tone (especially with Broadcast playback) had the most hall; headphones **off** sharpened the voice and took bass away. Then, with the **Voice tone set to Off** and only the playback preset changing, **Broadcast playback alone was the richest** — so the preset is not the problem. The earlier "double Broadcast" comparison cannot have been double processing: the voice test takes its clip **before** the tone stage (`CapturePipeline::process` taps, then applies the preset) and every playback renders that clip through **one** `VoiceTone` (`voice_test::render`); the live Voice tone setting is not passed to the test at all (`TestSettings` has no preset field) and only affects a real call. So the setting cannot change what the test plays, and the two "Broadcast + Broadcast" runs were the same audio: the difference came from a new take, the room, or expectation. Headphones off sounding sharp and thin is the echo canceller's 32 kHz processing, as measured. **Closed (Andy, 2026-12-13):** headset only, no speakers. With Voice tone **Off** and **headphones off** the four presets sound consistent; with **headphones on** there is a very slight "reverb", hard to place, and "pretty good now". That is the band above 12 kHz, not time: the echo canceller's suppressor used to take the room's high-frequency ambience away along with everything else above 12 kHz, and that ambience is what is heard as space. The presets are constant across the comparison, so they are not the cause, and the voice test applies one preset, never two. **No bug and no change to the chain:** the switch's trade is the whole point of it, it is slight, and the app copy and the Player guide now say a headset microphone may sound very slightly roomy. A high cut above 14 kHz in headphones mode is the lever if a real session ever makes it bothersome. The earlier "duplication in the playback" was never found in the path (two live output devices were the only way it could happen, and the audio is headset only).

## 0.8.4, released 2026-12-13: jobs pause, resume and clear (built and tested; not run on the VM)

`vtt-admin jobs pause` / `resume` / `clear [--older-than <days>]`. The pause is a row in a new table (migration `0068`)
that every claim checks, so it holds across worker restarts; AI jobs wait (an orphaned one too), deleting and purging
recordings still run. `clear` keeps the newest finished job and a failed, unreleased session job. **Tested:** the queue
contract on memory and on Postgres 18 (pause lets housekeeping through, holds a dead worker's job, resume; clear's
keeps), and the CLI tests (pause names a running job, `status` and `jobs list` show the pause, clear's counts and
errors). **Not yet:** run on the VM (migration 0068 applying on start, a pause holding a real session across a worker
restart).

## 0.8.4, released 2026-12-13: moments in the tale (built, prompts only; not run on a session)

The scribe's "Character moments" now names the beats to catch (a natural 20 or 1, a spell gone wrong, the table falling
quiet) and whose they were; the tale prompts weave at most 3 (session) or 2 (chapter, character) into the story and set
a spoken line apart as a `>` quote (at most 2 or 1), none when the notes hold none. No new model call. Choices and limits:
[the idea doc](tracker/specs/2026-12-10-moments-in-the-tale-idea.md#built-2026-12-12-the-choices-made). **Tested:** the
prompts' wording, and that the existing tidy, quote, length and cut steps keep a quote paragraph whole. **Not yet:** a
real or reprocessed session read back, so whether a local model finds real moments and invents none is unknown.

## Carried into 0.8.5

Found in Andy's use of 0.8.4 (2026-12-13), captured and not built: [the three problems](superpowers/specs/2026-12-13-0.8.5-captured-problems.md).

- **A session's title is missing seven times in eight.** The title is the tale's first line and only the bard writes
  it (one bullet in a long prompt, `ai/src/lib/prompts.ts:426`); nothing checks for it, so History dates the session
  instead. Seen on 8 sessions on the VM (1 titled), and in the local stress database (3 of 25 session tales headed).
  The instruction has been in the prompt since 2026-11-21, so it is the model dropping it, not old text.
- **The phone app in landscape is a short, wide card.** Every layout breakpoint keys on width (`phone.css:46`, `:66`);
  a landscape phone gets the desktop card and about 40% of the height for chat. Not seen on a real phone yet, only in
  a 700×330 browser window.
- **Recording off while the AI is wanted.** Unset `RECORDINGS_DIR` means no capture, no rows and no jobs, and the apps
  are never told; in the compose bundle the AI worker sits inside the `records` profile, so an operator with recording
  off has no worker for Recall indexing or (0.8.5) lore import, though both need no recording. Seen by reading the
  code and the compose file; not yet tried as an operator.

## Carried into 0.8.4

Skipped in 0.8.3 and moved to 0.8.4 (Andy, 2026-12-11). Each is described in the 0.8.3 section below.

- **Misheard names:** a name like `Pen Hollow` (for Penhallow) still becomes its own memory entry instead of a suggested merge. **Built (2026-12-12, unit-tested):** the session's memory update now uses the same near-spelling test as the sweep (it used only the per-word rule, so `Ser Alaric Pen Hollow` became an entry first and was suggested for folding only afterwards), and the test also matches a name against a run of the other's words, so `Pen Hollow` or `Alaric Pen Hollow` beside `Ser Alaric Penhallow` waits as a suggestion. Still not matched: a misheard surname with a different title added (`Captain Pen Hollow`); matching word runs on both sides would also pair relatives such as `Lady Ashgrove` and `Lord Ashgrave`. Not yet seen on a stress run.
- **Session 8's lost late reveal:** the Aurelio and Thessaly link and Hesper Doyle's fee; the 30-entry memory cap and one model call are the likely cause. **Looked into (2026-12-12, from the dev PC's stress database):** the cap was not it. In the 1x run (before 0.8.3's gap checks) session 8 taught memory 7 entries, all flood scenery, though the notes held the reveal; in the 10x run (with the gap checks) Brother Aurelio carries Magistrate Corvane Thessaly as an alias, so the link is now made. The fee is lost for another reason: Hesper Doyle is the DM's own glossary entry, and news about a DM's entry was thrown away, because the "suggested update" (`pending_gist`, migration 0058, already shown and accepted in the app) was never written by the worker. **Fixed, unit-tested and tested on Postgres:** what a session says of a DM's entry now waits as that suggested update; a promised reward is asked for in a quest's gist; and other names the model copies back with "also " in front (seen: `also Magistrate Corvane Thessaly`) are cleaned. **Seen on the VM's 10x run (2026-12-13):** Hesper's fee waits as her suggested update (see the 10x run above).
- **The six checks left to the DM** (merge suggestions, sparse-session honesty, the sword's aliases).
- **A real Whisper-fed session or live table** on the 0.8.3 code. Everything so far skipped Whisper.
- **Job controls on the VM:** a cancelled job not holding up the same campaign's later sessions; a cancel during a failover wait or a Claude call. Both only unit-tested.
- **Table talk in tales:** a phone ringing ("Phone rang, carry on"), dice totals and the DM's name reach the notes and the tales. Seen again on the 2026-12-11 reprocess (chapter 1, the session tale, Wes's and Dani's tales). **Built on `claude/project-thread-a5mzws` (2026-12-11), unit-tested only:** the bard is told to keep to the story, and a sentence with a real-world word (phone, computer, Game Master or the GM's name, the players, a bathroom break) is cut from every tale, unless the campaign's memory or the GM's notes use that word. Dice totals are left to the prompt (cutting would lose the event). Notes and the DM's brief are unfiltered. Still to see: the tales of a reprocessed stress session, or a live table.
- **Two stress-tool bugs:** creating the cast skips a member whose email is the tail of an existing one (`a@example.com` matches `stress-mira@example.com`); the tool crashes on the example fixture, which sets no character or storyteller. **Fixed (2026-12-12, unit-tested):** the account list is matched by whole address, and a player with no character or a campaign with no storyteller is set up without one (`stress/api.test.ts`). Not yet run against a server.
- **Deleting an account:** `vtt-admin` has none, so test accounts stay (the VM still holds `jobtest-dm` and `jobtest-player`). **Built (2026-12-12):** `vtt-admin user delete <email> [--yes]`, refused for the last Admin and for a campaign's DM. Tested with the CLI tests and the store contract on memory and on Postgres 18. Not yet run on the VM (deleting the two test accounts there is the first real use).

## 0.8.3, released 2026-12-11: AI quality — built and tested; stress-run results below

Design: [the 0.8.3 design](tracker/specs/2026-12-10-0.8.3-ai-quality-design.md). Plan: [the 0.8.3 plan](tracker/plans/2026-12-10-0.8.3-ai-quality.md). Worker-side only; no wire change.

**Built (all on `main`, ai suite 588 passed):**

- **Content gate** — a stretch under 60 words and 30 s is never put to a model (notes are "Nothing of note."); a thin opening chapter before a scene change folds forward.
- **Grounding** — names and quotes in notes must exist in the transcript, cast, glossary or memory; ungrounded lines are dropped, a third or more refuses the answer. A tale naming something its notes lack is rewritten once with the names listed, then the sentences are cut.
- **Repair ladder** — safer sampling, then half the text, then the next model in `OLLAMA_FALLBACK_MODELS`; a stall or a model not yet downloaded skips straight on; each job retry starts one model later; if every model is refused as invented, the notes with the inventions cut are used instead of failing the job.
- **Gap checks** — names spoken twice but not noted get one narrow extra question; names the notes hold that the memory answer lacks get a narrow question, then an entry built from the notes' own words (30-entry cap holds).
- **Job controls (2026-12-11)** — `vtt-admin jobs show`, `jobs cancel`, `jobs restart` and `campaign delete --cancel-jobs`. A cancel reaches the model call in progress through the job's abort signal (remote, local Ollama, Claude, a failover wait) within the 5 s check; migration `0067` adds the `cancelled` state and the progress line. Tested with the memory and Postgres queues and the CLI tests. **Run on the VM (0.8.3-dev.3, 2026-12-11), all passed:** migration 0067 applied on start; `jobs show` gives the live "doing" line; cancelling a queued job is immediate and marks its recording failed; cancelling a running job (a throwaway session, and the stress campaign's stage 2 mid chapter summaries on the gaming PC) stopped it in about 6 s, mid model call; `jobs restart` queues a fresh job and resets the recording; `campaign delete` refuses while a job runs and `--cancel-jobs` cancels it and deletes the campaign; `jobs list cancelled` works. **Only unit-tested:** a cancelled job not holding up the same campaign's later sessions (the throwaway campaign had one session); cancelling during a failover wait or a Claude call.
- **Tale review** — a second model lists unsupported sentences; they are cut, or the tale is rewritten once if over a quarter goes.
- **Clean cuts and plain quotes (2026-12-11)** — the 10x run's session 1 showed cuts leaving fragments: a `* ` paragraph (an italic quote's closing mark, shown as a bullet) in chapters 4 and 15, and ") or check doors" in a hero tale. One splitter (`quality/sentences.ts`) now serves grounding, the review and the length cap: no sentence ends inside brackets, and closing quotes and emphasis stay with their sentence. Every tale is then tidied (no stray bullet or bracket opening a paragraph, no emphasis left open), the bard is asked for speech in plain double quotes, and italic or bold quotes are flattened. Unit-tested with the run's own fragments. **Seen on the VM (2026-12-11, 0.8.3-dev.3):** session 1 of the stress campaign (10x, 23,000 words) reprocessed in 47 minutes; broken paragraphs went from 11 to none, italic quotes from 155 to none (all speech in plain double quotes), and no new names appeared (the DM brief's are from DM Notes). **One fragment left:** chapter 3 has `roof above. disaster"—but Wes's ears…`, the tail of a cut quote in the middle of a paragraph; the tidy step only checks where a paragraph starts. **Fixed the same day:** a sentence no longer ends inside an open quote (the quote's first half had been cut as a sentence of its own); unit-tested with that line, not yet seen on a new run. Blockquotes for standout lines stay with 0.8.4's moments.
- **Operator** — repairs are recorded in `jobs.models` and shown by `vtt-admin jobs list`/`status`; fallback model defaults in Compose and `install.sh`.
- **Stress tooling** — the scorer flags names in a tale that no script, cast, glossary or DM note holds (`invented`) and prints a repairs line; fault drills in `ai/test/lib/quality/faults.test.ts`.

**Run for real (2026-12-10, dev PC, GTX 1080 8 GB, host Ollama; the stress loader skips Whisper, so these times cover notes, tales and memory only).** Primary `qwen3.5:9b`, fallbacks `llama3.1:8b,qwen3.5:4b`, all eight stress sessions (200 to 1,500 words each), 12 to 22 minutes a session, about 90 minutes for the campaign, no job failed.

|                                                     | First run (memory step not yet on the ladder) | Clean run (after the fixes below)                                          |
| --------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| Caught                                              | 14                                            | 17                                                                         |
| Missed                                              | 7                                             | 3                                                                          |
| Invented (names in tales unsupported by the script) | 3, all scorer false positives                 | 0                                                                          |
| Leaked                                              | 0                                             | 0                                                                          |
| Ladder repairs over the campaign                    | 19 model moves, 6 aborts                      | 15 model moves, 9 aborts, 80 answers refused as invented, 54 as unreadable |

The first, unrepaired attempt at session 1 (before any of this) invented a temple and an Elara; the clean run's session 1 had none, and its memory held the named NPCs the first run dropped (Fennick Roe, Orla Brandt, Dorrit Skell). A model aborted on 9 calls across the clean run and every one was absorbed by the ladder.

**Found by the runs and fixed:** (1) a fallback model was treated as "not downloaded" after an earlier error invalidated its keeper, which failed session 2's job; it now stays available once seen. (2) The memory step called the model directly, so a token-repeat abort lost that session's whole memory (sessions 4, 6 and 8 of the first run); it now goes through the ladder and a test pins it.

**Known limits (still open after the clean run):**

- A mis-heard name (`Pen Hollow` for Ser Alaric Penhallow) becomes its own memory entry instead of a suggested merge: it is in the transcript, so grounding cannot cut it. Needs a near-spelling match against existing entries; not done in 0.8.3.
- Session 8's "flood" scene (thirty names at once) still loses the late reveal that links Brother Aurelio and Magistrate Thessaly, and Hesper Doyle's open fee; the 30-entry memory cap and one model call are the likely cause. Not investigated further.
- `p6-no-link` flagged a player search after sessions 6 and 7. Looked into: **not a leak.** The scorer searched for "Aurelio", a public NPC the players meet on purpose, and counted any hit; every hit was an ordinary tale, chapter or hero snippet. The hidden thing is the _link_ (Aurelio as the passenger or murderer), so the search check now counts a hit only when its text matches the whole forbidden pattern, and only among the sessions loaded up to the stage being scored. Rescoring stages 6 to 8 against the finished campaign finds 0 leaks.
- Six checks are left to the DM to judge (merge suggestions, sparse-session honesty, the sword's aliases).
- **Not run:** a real Whisper-fed session on the new code, or a live table.

**Longer sessions, 10x (2026-12-10/11, local GTX 1080, `next --all --length 10`).** Each staged session padded with seeded table talk (dice, rules, turn-taking, side chatter) to 2,300 to 23,000 words; Whisper still skipped. No job failed or retried.

| Session | Words  | Minutes (1x run) | Caught · missed · wrong · invented |
| ------- | ------ | ---------------- | ---------------------------------- |
| 1       | 23,009 | 61 (about 20)    | 0 · 5 · 0 · 0                      |
| 2       | 22,511 | 53               | 1 · 7 · 0 · 1                      |
| 3       | 16,631 | 43               | 2 · 2 · 1 · 2                      |
| 4       | 13,443 | 34               | 3 · 2 · 1 · 1                      |
| 5       | 13,789 | 31               | 9 · 1 · 1 · 1                      |
| 6       | 14,308 | 34               | 14 · 1 · 1 · 2                     |
| 7       | 2,306  | 12               | 14 · 1 · 1 · 1                     |
| 8       | 14,604 | 31               | 17 · 2 · 1 · 1                     |

About 5 hours in all. Time grows far slower than length (10x the words, about 2.5 to 3x the time). The ladder made 45 model moves, 90 aborts (65 in session 1 alone), 6 splits, 122 ungrounded and 135 unreadable refusals. By the end, memory scores about as well as the 1x run (17 caught), with `p8-fee` now missed. What broke:

- **Memory overflows on a long session, silently.** Sessions 1 and 2 (about 23,000 words) both logged `campaign memory not updated: … the prompt is longer than the context length` (8k local context) and ended `done`. Their NPCs only reached memory when later sessions named them again. The memory step sends every chapter's notes in one prompt and does not split; this is the strain point. **Fixed (2026-12-11):** the memory step now batches the notes to fit the window (and halves a batch the model still refuses as too long), and a session that teaches memory nothing records why in the job's repairs, shown by `vtt-admin` and the stress report. Tested with fakes; not yet re-run at 10x.
- **Table talk reaches the tales.** "Hollis acted as Game Master" in the notes, and "a gift from the Game Master" and dice totals in a character tale. Real tables have this chatter too, so the filler is a fair test here.
- A character tale puts "later identified as Brother Aurelio" next to "a passenger in a grey cloak whose face Marta never saw" (session 6). It never states the link, but the scorer's regex matched across the sentences; it reads as a hint rather than a leak.
- `Pen Hollow` and the `p1-key` miss are the same as in the 1x run.

**Built after the 10x run (2026-12-11), tested with fakes, not yet run on a campaign:**

- **Remote ladder.** With a remote LLM the ladder used to have one remote rung and then the server's CPU, so the first
  abort, every tale review and every job retry would have run on the VM's CPU (the stress runs could not show it: the
  worker and Ollama shared one machine). Now `ai.llm.fallback-models` names other models on the remote; the ladder
  climbs those first, with its sampling; retries and the reviewer stay there; local CPU only when all choke or the
  remote stops answering. 401/403/404 fall back at once.
- **Duplicate sweep and fold-in.** Every entry against every other after each session; accepting the suggestion folds
  the duplicate in (tested on Postgres).
- **Connections pass.** One call a session, at most 24 pairs; same → suggestion, related → link.
- **Scorer fix.** The readback counted every glossary term as having a pending suggestion (every term carries an empty
  `nameSuggestions` list), so `suggested` checks were matched against the whole glossary and may have been caught too
  easily in both earlier runs. A misheard-name plant held as a suggested merge now counts as caught.

**Small local model for supervising and small tasks: measured 2026-12-11, not suitable on the dev VM, parked.** The idea
(Andy): a small model on the server's CPU takes short tasks off the remote GPU and makes supervisory calls. Benchmark:
the connections question over 12 pairs from the stress campaign with known answers (same / related / none, including a
homonym, a false claim, a replacement and a rename), one call, real prompt and parser:

| Model            | Where    | Right | Wrong "same" | Time             | Speed                                |
| ---------------- | -------- | ----- | ------------ | ---------------- | ------------------------------------ |
| `ministral-3:8b` | 1080 GPU | 8/12  | 0            | 4 s (+17 s load) | 33 tokens/s                          |
| `qwen3.5:4b`     | VM CPU   | 6/12  | 0            | 273 s            | prompt 3 tokens/s, answer 2 tokens/s |
| `llama3.2:3b`    | VM CPU   | 5/12  | 3            | 591 s            | answer 0.3–0.7 tokens/s              |

The VM's Xeon E5645 has no AVX, FMA or F16C, which llama.cpp relies on, so reading even an 800-token prompt takes about
4 minutes: too slow for a supervisor, and slower than the 1080 queue it would relieve. The small models were also worse
judges: `qwen3.5:4b` mostly answered "none", and `llama3.2:3b` merged three pairs that are not the same (a key and a
chest, a quay and a guild, a clerk and a sword), which in the memory would be the worst kind of mistake. The supervising
stays in code (the sticky ladder above). Revisit only on a server with AVX2, or as a small model on the remote GPU.

**The same CPU makes the local fallback a poor safety net on this VM:** an 8B model would write well under 1 token a
second, so a session that fell back to local would take days. On a server like this, `ai.fallback.enabled false` (wait
for the remote) is the better setting.

## 0.8.2, released 2026-12-09: memory grows (built and tested; the memory system not yet run end to end)

- **Run by Andy:** dev builds `0.8.2-dev.1` to `dev.3` on the dev VM (server on dev.3 from 2026-12-09) and the desktop
  app on Windows, Ubuntu (GNOME) and CachyOS (KDE): tray menu icons on every OS, Connecting… and the failed-join notice
  behind a restrictive firewall, End Session and Hang Up, the Recall fixes. "All the other changes check out" (Andy).
- **The Linux corner square** (since 0.8.0 or earlier) was found by bisecting the page in the inspector: the magic-item
  glow's `filter: drop-shadow`. With it gone the main window's first paint fell from about 2.6 s to 0.4 s (debug build).
- **Not confirmed:** the memory system as a whole over many sessions (one real recording, then the tale, brief,
  Suggested updates and the worker's progress lines). That is 0.8.3's stress test
  ([design](tracker/specs/2026-12-09-memory-stress-campaign-design.md)). The 90-second give-up after a network drop has
  not been seen on a real network.
- Checked before the tag: lint (no errors), typecheck, every npm workspace's tests, `cargo fmt`, clippy (no warnings)
  and the Rust tests, after an `npm update` of the dependencies.

## 0.8.2 phase 5 (shipped in 0.8.2, 2026-12-09): what the DM sees (built and tested; not looked at in the running app)

- Built: glossary screen (gist edit, heard-in counts, relations with delete, Suggested updates with Accept/Dismiss for
  near-miss spellings and pending gists), `GET /gm/glossary` entries carry `nameSuggestions`, `POST .../pending` takes an
  optional `suggestionId` (no new route, wire contract hash unchanged), `/npc` adds people met from the glossary.
- **Not confirmed:** how the screen looks and reads in the real window (light and dark), and that `/npc` stays quick on a
  campaign with hundreds of people (the list is fetched once per campaign open, not per keystroke).
- **Gaps:** search of the glossary and handouts through the shared framework is not a new screen: Recall and History
  already reach entries and shared handouts since phase 1. The release followed on 2026-12-09 (above).

## 0.8.2 phase 4 (shipped in 0.8.2, 2026-12-09): memory feeds the AI (built and tested; not run on a real model)

- Built: `buildMemoryPackage` (score, word budgets 250/400/600, floor 2.5, relations, table-only for the tale) replacing
  `relevantMemory`; confident learned names in Whisper's vocabulary; the Ollama call streams with first-word and stall
  limits and progress logging. `ai` 600 tests on Postgres 18 (524 in memory).
- **Not confirmed:** whether the budgets and the 2.5 floor give good tales on a real campaign (they are my first
  numbers; watch what a tale is shown, in `jobs` logs), that streaming behaves on the dev VM's Ollama (an older Ollama, a
  remote that buffers its stream) and that 20 and 3 minutes suit a no-AVX CPU on a long prompt.
- **Gaps:** "sessions since last seen" is inferred from entries' last-seen times, so a session that taught nothing does not
  count as a session; remote and cloud calls still use the one total timeout.

## 0.8.2 phase 3 (shipped in 0.8.2, 2026-12-09): memory learns (built and tested; not run on a real campaign)

- Built: derived passage ids; the shared name matcher (`ai/src/lib/names.ts`); `glossary_evidence` and entry visibility
  following it (refreshed at the end of every index job); relations and threads in the memory call (one fact per pair);
  near-miss names held in `glossary_suggestions`; Recall marks promoted (entries counted as recalled, table-readable
  opened passages offered to the memory step). `ai` 588 tests on Postgres 18 (512 in memory), backend 1261 / 1221.
- **Not confirmed:** what a real model writes for `relation` and `thread` lines (the prompt is new and untried on a
  real model), how many near-misses a real campaign makes, and the evidence refresh time on a campaign with thousands of
  passages (it is one full-text query per entry).
- **Gaps:** nothing shows suggestions, relations or evidence yet (phase 5 is the screen); evidence is refreshed at the end of
  an index job, not on each live chat or DM Notes save, so an entry's visibility can lag by hours; a thread has no
  open/resolved state beyond its gist; a marked DM-only passage is counted but never offered to the memory step.

## 0.8.2 phase 2 (shipped in 0.8.2, 2026-12-09): usage counters (built and tested; not run on a server)

- Built: the `usage.counters` setting (off by default), daily per-campaign counts with salted per-day hashes for "how
  many people", a counter that writes once a minute, counting in an HTTP middleware (listed routes, success only) and
  in the hub (accepted frames), empty-search outcomes, and `vtt-admin usage show / export / clear`. Backend 1258 on
  Postgres 18 (1218 in memory); a test checks every counted route still exists in the wire inventory.
- Not confirmed: a real table's counts over a session, and the flush on shutdown under `docker stop`.
- **Gaps:** no in-app notice that counting is on (needs an additive field and a place in the app; Andy to decide);
  sign-ins are not counted (they have no account at the time); a live frame is counted on receipt, so one the hub then
  refuses (a player's DM-only action) still counts.

## 0.8.2 phase 1 (shipped in 0.8.2, 2026-12-09): one search (built and tested; not run on a server)

- Built: tales indexed, an audience on every passage (with a database check), words indexed with Recall off, chat tied to
  its session, an upgrade job, the shared search service, History search and Recall on it. Tests: `ai` 552 and
  backend 1219 on Postgres 18 (1185 in memory), `shared`, panels, web and ui-kit green; the 14 fixed questions find 11 by
  words alone (the floor; History's old query found 5).
- **Not confirmed:** the upgrade job on a real campaign (time, and Recall saying "learning" meanwhile), a player's
  History search on a server, and how long indexing the tales takes on the dev VM's CPU.

## 0.8.1, released 2026-12-08: nobody left connected after the game (built and tested; barely run in the app)

- The server's recording rules, the app's timers, mic and sleep rules, the tray's Recording menu and the banners are
  built, with "End Session" replacing "Hang up everyone" after Andy's first look; every rule has a test with a fake clock or fake events.
- Andy tried the first banners and tray in dev builds and had them reworked. **Not confirmed in the running app:** the
  warning with the window closed, its sound, sleep and wake, and "End Session" with two clients. To try them quickly,
  turn the `table.*` settings down to 1.
- Assumed, unconfirmed: the voice room's speaker list includes the player themself, with their account id as identity
  (the "Resume recording" banner also hears it from the server).

## 0.8.1, released 2026-12-08: Recall opens its source, with page and time

- Tests green: `ai` 538 and backend 1190 on Postgres (480 and 1156 in memory), panels 702, `shared` 213; type-check
  clean. Migration `0060` checked on a fresh database: only campaigns with a PDF are marked for re-indexing.
- In `v0.8.1-dev.1` on the dev VM, Andy found everything working except **Open PDF in DM Notes, page N**, which only
  opened DM Notes. That is fixed in the release; the fix has not been confirmed in the app.

## 0.8.0 (released 2026-12-06), 2026-12-05: protocol 6 and Recall — built and tested; not yet run as a whole stack or in the app

**On the dev VM (2026-12-05):** `v0.8.0-dev.1` failed safely: CI had built pgvector with `-march=native`, and Postgres died with
"Illegal instruction" on the VM's no-AVX Xeon when the migration created the extension (rolled back; the database stayed at
0056). `v0.8.0-dev.2` builds it portably (`OPTFLAGS=""`, proven on the VM's CPU first) and is running: migrations to 0059,
pgvector 0.8.7, memory merged into the glossary (43 old rows kept as `campaign_memory_premerge`), backend healthy, and the
first indexing of 3 campaigns under way on the VM's CPU.

Plan: [0.8.0 contract and Recall](tracker/plans/2026-12-04-0.8.0-contract-and-recall-plan.md).

| What                                                                                                     | State                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Server, rows 1–5 (Recall search, context, marks; Recall state; glossary memory; lore routes)             | Built; backend suite green in memory and **on Postgres 18 + pgvector** (1184 tests), `ai` 522, `shared` 213.                                                                                                                                                                               |
| Indexing (bulk job, backfill, re-embed, PDFs, live writes, voice gate, remote indexing with model probe) | Built and unit-tested on both stores. **Not yet run against a real Ollama** in the built stack.                                                                                                                                                                                            |
| Upgrade of a 0.7.2 database                                                                              | Verified on a **scratch volume** (not the VM): a `postgres:18-alpine` volume with 0.7.2 data started on `vtt-chat-postgres`, migrations 0057–0059 applied, memory merged into the glossary (the DM's term kept), `campaign_memory_premerge` kept, the campaign queued for its first index. |
| Desktop app (Recall panel, tray item, Ctrl+Shift+R, relays)                                              | Built; panels 680 tests, Rust 211 + clippy clean. **Not yet opened in the running app.**                                                                                                                                                                                                   |
| Not in 0.8.0                                                                                             | Relations and threads written by the memory call, promotion of recall marks, the ranked package, glossary suggestions from memory (0.8.1); the lore pipeline and screens (0.8.2).                                                                                                          |

## Stage 16 (0.8.0): the Recall spike, 2026-12-04 — run on the dev VM; nothing built

Throwaway code in `scripts/spikes/recall/`; full results in the [design](tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md#spike-results-2026-12-04).

| What                                                  | State                                                                                                                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Postgres 18 Alpine + pgvector 0.8.7                   | Built; took over a copy of the VM's real volume with all 73 btree indexes passing `amcheck`. **The product image is not built yet.**                                                       |
| Hybrid search (256-dim vectors + rare-word full-text) | 12/14 hits in the top 3 on the synthetic session (today's History search: 5/14); 0.63 s median at ~200 sessions on the no-AVX VM, idle. 2.6 s while a local LLM generates; 1.3–2.2 s cold. |
| Indexing                                              | ~13 s per passage on the VM; ~45× faster on Andy's gaming PC (same model build, identical vectors).                                                                                        |
| Not measured                                          | Voice glitches during searches on a live call; real four-hour transcripts (scale tests used synthetic copies).                                                                             |

## 0.7.2 (released 2026-12-04): the D&D Beyond sheet link — built, unit-tested, not yet run on real machines

No wire change (the roster's `character.sheetUrl` has been served since 0.7.0). Built: `sheetLink()` (shared; only a `https` D&D Beyond character page passes, rewritten to the clean public address), the icon in the desktop hover card and details (opens through the Rust `open_external_link`, which allows only `http` and `https`), and on the phone a link in the rail card and details (a new tab, `noopener`). **Not verified:** how the icon sits in the running apps, and the system browser opening on each OS.

## 0.7.2 (released 2026-12-04): `/npc` and the handout audience mark — built, unit-tested, not yet run on real machines

Design: `docs/tracker/specs/2026-12-04-0.7.2-npc-design.md`. Built: the parser (`/npc`, language first, `do`, quotes, name limit, DM-only), the DM-only autocomplete, `speaker` carried by the desktop (Rust `chat_frame`), the phone socket and both composers; `npcView` on the server for the live frame (sent per recipient), a reconnect's replay, the snapshot and History, and the recording naming the character; the chat card with the character's name and the DM's quiet "you"; and, with it, the **`audience`** word on `handout.shown` (additive: `all` or `some`) and the card mark in both apps. Tested on the in-memory stores and real Postgres: that a player never receives the DM's id or name on an NPC line by any path. **Not verified:** how it reads in the running apps, the language fonts per OS, and the audience mark's look. One wire addition worth knowing: `audience` on `handout.shown` (an older app ignores it).

## 0.7.2 (released 2026-12-04): activity on the other tables and the weekly digest — built, unit-tested, not yet run on real machines

Design and plan: `docs/tracker/specs/2026-12-04-0.7.2-table-activity-design.md`, `docs/tracker/plans/2026-12-04-0.7.2-table-activity-plan.md`. No wire addition: the apps learn the server can send mail from the existing `mail` flag on `/api/auth/providers` (so the `digestAvailable` field Andy approved was not needed). Built: migration 0056 (every account off, default off, `last_digest_at`), the digest job (hourly tick, day and hour from `DIGEST_DAY` and `DIGEST_HOUR`, counts only, skipped when empty, an account re-read and only its own column written, so an opt-out or deletion mid-run is honoured; found by a security review), the email, the desktop counts store with `table.activity` relayed live-only, the read marker, the switcher and top-bar marks, Settings → Notifications (level and digest, via `account_digest`), and the phone's counts, header mark and Notifications screen. Tested on the in-memory stores and on real Postgres 18 and Valkey: the slot maths, the digest rules, the round trip. **Not verified:** a real SMTP send and the email in mail clients; the Friday timing on a real server; the screens in the running apps; that `table.activity` really reaches a second device in practice; how the count and the mark read on a phone.

## 0.7.2 (released 2026-12-04): the aside and the mute request — built, unit-tested, not yet run on real machines

Design and plan: `docs/tracker/specs/2026-12-04-0.7.2-aside-and-mute-design.md`, `docs/tracker/plans/2026-12-04-0.7.2-aside-and-mute-plan.md`. No wire change. Built: effects refused during a talk (`conflict`; `scene.stop` allowed) and the DM's `soundboard` track kept for the table but cut for the player taken aside (trusted only from the DM in the talk: a security review found a renamed player track could otherwise slip the cut, now tested); the banner's elapsed clock and the player's End button (desktop and phone); the Ctrl+Shift+E hotkey, a no-op unless in a talk; the DM's voice returning to normal when a talk starts; the sound drawer dimmed; `player.mute` and `player.muteRequested` through `rust-sync`; the app muting itself on a request (`MicGate.requested`, cleared on any unmute) with a pop-up; the player's notice with Unmute and the DM's "landed" notice; the rail's **Ask to mute** item. **Not verified:** the hotkey on Windows, macOS and Wayland; the capture device actually releasing on a request, and the OS microphone light going out; the table really hearing the scene but not the aside's player through LiveKit (tested against a fake router only); the pop-up on each OS; the rail menu item and the banner look in the running app. There is no render test for the rail's menu item (its rule, `canAskToMute`, is tested).

## 0.7.2 (released 2026-12-04): the help guides — built, unit-tested, not yet run against a real server and app

The Player, DM and Operator guides are Markdown held by the server at `/help` (`HELP_DIR`, built by `scripts/build-help.sh`; no REST route, so the contract and protocol are unchanged). Built: the guide split, the static route, the Dockerfile stage and installer step, the web reader (`/help`, `/help/operator`) and the phone menu's Help item, `/help` in both apps, the desktop help window (Rust `help_fetch`, per-server kept copy), and the Operator address in `vtt-admin help` and the installers. Tested: the build script, the route (served, never cached, no listing or escape), the guide link and picture rules, the renderer, the desktop window's states, the Rust helpers; the web reader was also opened against a locally running server (tabs, section links, pictures, tables, the Operator page). **Not verified:** the desktop window against a real server, the container build and the native installer with the new step, and the phone menu on a phone.

## 0.7.1 (released), 2026-12-03: handouts, history, the table card and the update screen — tried by Andy on dev.3, except the points below

Client only, apart from three additive fields on the table list (`dmUserId`, `dmAvatarUrl`, `playerCount`; see SYNC-PROTOCOL.md) and the `sessionTally` helper in `shared/`. Built: the share button and the DM's right-click player list, player pass-to-party, pins, archive, tags and filters on the desktop; read-only versions plus picture upload on the phone; unread sessions, Read all, Mark unread, the 5-second read, and search that opens at the match (both apps). Tested: panels-ui and web suites, typecheck, lint, Prettier. **Not verified:** any of it in the real running apps, the right-click menu on Windows and macOS (WebView differences), and the phone's picture upload from a real camera roll. Design: `docs/tracker/specs/2026-12-03-0.7.1-handouts-and-history-design.md`.

**Also in 0.7.1: the table card** (one `TableCard` for the switcher, the first-run chooser and the phone: role badge, name and player count, the DM, the next session joined underneath with the answer counts on its buttons and a hover or expander for its description; the DM and "Tables" naming everywhere). Unit-tested, **not yet seen in the running apps**.

**Also in 0.7.1: the "Update needed" screen** (`UpdateRequiredModal`, `use_dev_feed`, `app_quit`). Unit-tested (a Rust test for the feed rule, 9 and 10 panel tests); **not yet run through a real update**, nor against a real server on a different MAJOR.MINOR. Only the main window is blocked; Settings and the other windows are reachable only through it or the tray.

## 0.7.0 (released 2026-12-02), 2026-12-02: protocol 5, Postgres 18 and Valkey 9.1 — built; verified on a scratch stack, not yet on the VM

What is built: the fourteen wire rows of [the protocol 5 inventory](tracker/specs/2026-12-02-protocol-5-wire-inventory.md) on the server (rows 1 to 14: the fields, routes and events, not the screens that come in 0.7.1 and 0.7.2), the small uses of them in the desktop and phone apps, the Postgres 18 and Valkey 9.1.4 move, and an upgrade script for it.

| What                                                                                             | State                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server fields, routes and events (rows 1 to 14)                                                  | Built; backend suite green on the in-memory store **and on a real Postgres 18** (1048 tests). Running on Postgres found three bugs the in-memory run could not (a missing bind parameter, two NOT NULL columns, two archive tables with no stated reason), all fixed. |
| Desktop and phone uses (Create flag, DM name, device details, History title, account favourites) | Built and unit-tested; **not seen in the running apps yet**.                                                                                                                                                                                                          |
| `upgrade-postgres-18.sh`                                                                         | Run against a throwaway Postgres 17 volume holding 5 users, 2 campaigns, 7 recordings (`VTT_DOCKER_TESTS=1 infra/compose/upgrade-postgres-18.test.sh`): counts matched, old volume kept, dump kept. **Not yet run on the VM's real data**; do a backup first.         |
| Valkey 9.1.4                                                                                     | Starts and answers `PONG`; nothing migrates. Not yet run under LiveKit load.                                                                                                                                                                                          |
| Claimed-item delete (row 15)                                                                     | Built and tested: the DM's Remove button is disabled with a reason on a claimed item. Not seen in the running app.                                                                                                                                                    |
| Not in 0.7.0                                                                                     | The screens for handouts and history (0.7.1); the aside timer and end, mute button, activity dots, `/npc`, sheet link and digest job (0.7.2); favourites' number-key binding (a 0.7.x patch).                                                                         |

## 0.6.6 (released 2026-11-27), 2026-11-27: voice tone, 64 kbps, Linux device list, tale length — built and unit-tested, not yet heard

Built after Andy's first real mini-session found the voice flat and dull next to Discord, with a faint echo. Unit-tested without a sound card: `engine/voice_tone.rs` (filter gains, compressor, limiter, silence), `engine/device_list.rs` (the Linux PCM filter), the tale's word limit and hard trim (`ai/src/lib/taleLength.ts`), the preset's saved setting and the Settings row. **Not verified:** that Natural, Warm or Broadcast _sounds_ better on real headsets (a listening test on dev.1), that 64 kbps reaches the receiver (check the track's bitrate in a call), the device list on Windows and macOS (unchanged by design, not re-run), and the cause of the faint echo, which is still open (it may be the RNNoise Light blend or the noise stack; Andy did not run the A/B). A tale on a ten-second recording has not been re-run on the real job. **Voice test (Settings → Audio):** built after dev.1 (so in dev.2): engine logic unit-tested, the device streams open and close in the ignored hardware test on the dev PC, the panel typechecks and its status text is tested; **not seen in the real window**, and whether the playback sounds right is unheard.

## AI summary pipeline reliability (interim), 2026-11-26

**Built and unit-tested**, following
[docs/tracker/plans/2026-11-26-ai-pipeline-reliability-interim-fix.md](../docs/tracker/plans/2026-11-26-ai-pipeline-reliability-interim-fix.md)
(design: [docs/tracker/specs/2026-11-26-ai-pipeline-reliability-design.md](../docs/tracker/specs/2026-11-26-ai-pipeline-reliability-design.md)).
Found while running a real GPU-vs-CPU timing comparison: the job died with "fetch failed" at
almost exactly the one-hour mark, three times across its retries. Root cause was a hardcoded
60-minute request timeout (`longFetch.ts`) — the only timeout a local Ollama call actually had —
tripping on a chunk that genuinely couldn't finish on CPU in time, plus a remote "token repeat
limit" abort being classified identically to the server being unreachable, silently triggering
the same permanent fallback-to-local a real outage would.

**Revised the same day, after review and a follow-up conversation with Andy:** the first build
gated local-CPU LLM fallback on the recording's duration (`ai.fallback.max-local-minutes`,
default 20 minutes). Review correctly flagged that this effectively disabled fallback for any real
session (3–5 hours), contradicting CLAUDE.md §5's "never lost" promise. Andy's call: uphold it —
a job should never be refused for being long, and should run as long as it genuinely takes
("I just want this to complete even if it takes 8+ hours… no one cares because they are
sleeping"). `ai.fallback.max-local-minutes` now defaults to **no limit** (`null`) and stays only
as an _opt-in_ cap for an operator who deliberately wants the opposite (0 = never fall back to
local, a number = that many minutes). What actually protects against the original bug — a job
grinding for nothing — is the repeat-limit classification and retry-once-then-fail (below), plus
a per-call liveness bound, not a guess about total duration: those catch a call that's genuinely
_stuck_, and a merely _slow_ one is allowed to keep going, call after call, for as long as it
takes. A local generate call's own timeout (`LOCAL_GENERATE_TIMEOUT_MS`) is **45 minutes** (raised
from an initial 20 during review — on the project's own no-AVX test VM, measured elsewhere
([RECORDING-AND-SUMMARIES.md](architecture/RECORDING-AND-SUMMARIES.md), "Sampling": 3.2 read / 1.8 write
tokens/s, versus roughly 50–100/8–12 on a modern CPU), a single 6,000-char chunk is itself close
to 20 minutes, which left too little margin for a bound meant to catch only a genuinely hung call,
not a slow one). This is deliberately a liveness check, not a size gate: if a call times out, that
one attempt fails, and the job resumes from its already-completed chapters on retry (existing
machinery, unchanged) — a stuck call costs one attempt, never the whole recording.

The default note-taking chunk size (`DEFAULT_CHUNK_CHARS`) is halved, 12,000 → 6,000 characters,
to bound a single call's worst-case generation time further. A repeat-limit abort is retried once
on the same backend before the job fails with a message that names it plainly, rather than a
generic "fetch failed"/"unreachable". The scribe's note-taking prompt was also tightened to
prioritise consequential events over exhaustive completeness — a deliberate, flagged relaxation of
the scribe's own completeness instruction (not of the structured scribe (0.6.2)'s "decision 7," the unreadable-notes
retry ladder, which this leaves untouched), scoped to this release and meant to be revisited once
the Campaign Graph (0.7+) exists.

**Explicitly out of scope** (interim fix, not the real solution): the Campaign Graph itself; real
mid-call progress-watching (streaming tokens from Ollama and extending a live call rather than
waiting for the whole response) — Andy asked about this directly; it's a real 0.7+ possibility,
not built here, because it needs switching every local/remote generate call from `stream: false`
to `stream: true`, a bigger architectural change than this fix's bounded-timeout-plus-resumable-
retry approach, which delivers the same practical outcome (slow jobs finish, stuck ones don't
block forever) without it; automatic re-chunking when a repeat-limit abort recurs ("job
optimisation"); cross-chapter LLM concurrency.

**Verified:** `npm test -w shared && npm test -w ai && npm test -w backend`, `npm run lint`,
`npm run format:check` and `npm run typecheck` all clean. **Not yet verified:** a real local-only
run against the actual recording that triggered this, to see how many hours it genuinely takes
end to end and whether 45 minutes gives real chunks enough margin on that hardware.

**Real-world retest, 2026-11-27: the "fetch failed" recording, re-run against the fix.** Found the
retry resumed only once every chapter had already succeeded, not from a mid-batch failure — the
claim above ("the job resumes from its already-completed chapters on retry") was true for a later
phase failing after notes were fully stored, not for note-taking itself dying partway through a
many-chapter recording, which is exactly what this recording did on every attempt. Fixed: each
chapter's notes are now cached as soon as they're taken (`chapter_notes_cache`, a table separate
from `summaries` so a half-finished chapter is never visible through the records API), and a retry
checks it before calling the scribe again. Also traced the repeat-limit abort itself to its real
cause by replaying the failing content directly against the remote Ollama server, outside the job:
not the model's weights (a re-pull "fixed" it only by coincidence — deleting a model forces an
unload), not the content (a trivial one-line prompt failed too, once the server had been under
load for a while), not `repeat_penalty` or disabling "thinking" (both tested, no effect). It is the
server's loaded GPU/runtime state degrading under sustained serving until every call aborts,
confirmed by forcing an unload+reload (`keep_alive: 0`) and watching the exact same failing
prompt succeed immediately after — then degrade again within that one job's own call volume.
Swapping to a smaller model (`qwen3.5:4b`) on the same server showed the same degradation, ruling
out model size. That part is an operator-side Ollama/GPU issue, not something this code can fix;
`docs/guides/OPERATOR-GUIDE.md` §11 has the diagnosis and the reload workaround.

**Resolution, same day: the recording completed end to end for the first time.** The per-chapter
cache meant each retry only had to redo the one chapter still failing, narrowing the problem down
chapter by chapter instead of restarting from scratch; direct, repeated testing against the
content showed the abort was genuinely probabilistic, not a deterministic trigger from that
chapter's content. Andy then updated Ollama (0.40.17 → 0.40.18, a llama.cpp bump), set
`OLLAMA_NUM_PARALLEL=1` (serializing requests — concurrent chapters had shared the GPU earlier in
this same investigation), dropped the quantized `OLLAMA_KV_CACHE_TYPE=q8_0` for the full-precision
default, and raised `OLLAMA_CONTEXT_LENGTH` 12288 → 16384; `ai.llm.context` was raised to match.
After an Ollama restart with that config, the stubborn chapter succeeded and the whole job
completed: 10 chapter summaries, 5 character tales, the DM brief, the combined notes and the
session tale, all written. Which of those changes actually mattered isn't isolated — they were
applied together under time pressure — but `OLLAMA_NUM_PARALLEL=1` is the best-supported one,
matching the concurrent-GPU-load pattern observed earlier. **A real local-only (CPU fallback) run
of this recording is still not verified** — only the remote GPU path has now completed cleanly.

**Also found and fixed the same day:** a character's tale shared a chapter's word cap (~175 words);
reading `ministral-3:8b`'s tales back (the model now in use, chosen after this same investigation)
they ran to roughly double that. Character tales now have their own, smaller cap (100/150/200
across short/default/long) instead of deriving from the session's.

## Adaptive audio-pipeline concurrency, 2026-11-26

**Built and unit-tested**, following
[docs/tracker/plans/2026-11-26-adaptive-audio-pipeline-concurrency.md](../docs/tracker/plans/2026-11-26-adaptive-audio-pipeline-concurrency.md)
(design: [docs/tracker/specs/2026-11-26-adaptive-audio-pipeline-concurrency-design.md](../docs/tracker/specs/2026-11-26-adaptive-audio-pipeline-concurrency-design.md)).
Found while checking a real session's processing time on the VM: tracks transcribed one at a time,
and within a track, windows one at a time — Whisper spends most of its time waiting on the next
sliced clip, not transcribing. `processRecording.ts`'s track loop now dispatches several tracks at
once through a small concurrency pool (`dynamicPool.ts`), with a shared mutex keeping Whisper
itself at one request in flight regardless of how many tracks run concurrently. How many tracks run
at once comes from a new activity governor (`activityGovernor.ts`): a disposable mirror of the
backend's online-user count (new `instance_runtime` table, written by `hub.ts` on every
connect/disconnect) drives it first — nobody online uses up to the host's core count, anyone online
drops to a conservative default (`ai.processing.active-concurrency`, 2) — and CPU load
(`ai.processing.cpu-threshold-percent`, 70%) is a backup clamp to 1, consulted only once presence
says someone's there. An unreadable presence signal fails toward "someone's online," the opposite
of `quietGate`'s own fail-open convention, since here the wrong default is the one that would
contend with a real player. `quietGate`'s existing hard pause (`ai.pause-while-recording`) now also
covers this track dispatch, closing a gap where parallel clip-prep would otherwise have run even
while a table recorded elsewhere.

**Explicitly out of scope** (Andy, during planning): cross-recording concurrency — the worker still
processes exactly one job (one recording) at a time, tables strictly in order; multiple concurrent
Whisper requests — the bottleneck identified was clip preparation, not Whisper's own throughput.

**Verified:** `npm run lint && npm run build && npm run typecheck && npm test && npm run format:check`
all clean across the whole repo. **Not yet verified:** a real multi-track reprocess on the dev VM
actually overlapping tracks in the worker log (the plan's own "Done when" calls for a manual
spot-check before trusting this in practice); the Postgres-backed `onlineUserCount` test runs only
in skipped form in every environment used so far (no `TEST_DATABASE_URL` set).

## AI context-window tuning via `vtt-admin status`, 2026-11-24

**Built, on branch `worktree-ai-context-tuning`, following
[docs/tracker/plans/2026-11-24-ai-context-tuning.md](../docs/tracker/plans/2026-11-24-ai-context-tuning.md):**
closes two of the chunking work's own gaps (below) and gives the operator a way to check and fix a
context-window mismatch instead of guessing. `vtt-admin status` gains an AI section: for `local`/`remote` it
grades what the worker finds asking Ollama directly (`/api/ps` for what's actually being served,
`/api/show` for the model's trained maximum) against what the app assumes; for Claude, a built-in per-model
table (`ai/consts/claude.ts`) now drives the real window directly, no setting involved. Assuming _more_ than
the backend can serve fails the check — a real truncation risk, not a formality; assuming _less_ (unused
headroom) is a warning with a hint. `vtt-admin status --tune` applies whatever was found. Along the way,
`local`'s own fixed `num_ctx` (hardcoded 8,192 in the worker) was replaced with the configured
`ai.llm.context`, read fresh on every call — `local` had never actually been tunable before this.

**Known limits:** the worker checks periodically, independent of job processing (never on the job's own hot
path), so `status` can be a few minutes stale after a config change; `--tune` acts on that last-checked
value, not a fresh on-demand query. The bigger `vtt-admin test ai|voice|full` idea and external
connectivity checking were both parked (ROADMAP.md, Future ideas) rather than built now.

## The 0.6.3 to 0.6.7 polish, 0.6.4 (2026-11-25): built and unit-tested; the desktop screens seen by Andy on dev.2, the rest not yet run for real

Dev builds `0.6.4-dev.1` and `dev.2` were deployed to the VM. **Andy looked at dev.2 in the real desktop app** and liked the campaign chooser; what he asked for after that (below, marked _after dev.2_) is built but has only been unit-tested. The full session 4 test, run by Andy on the released 0.6.4, closes the stage.

- **Icon audit and the lucide fixes** (dev.1): Coins no longer shows a door, the 11 starter boards and 4 scenes have icons, the ability tiles carry watermarks, the campaign chooser is cards with a dry quip (seen: "looks great"), and Game Icons is parked in Future ideas. The context-window status fix is in dev.1 too.
- **Language spans:** `[words](lang:dwarvish)` and a fenced block named for a language, in handouts, notes and tales, in both apps (`makeLangComponents` in `ui-kit`), and the bard may write them. Known limit: a search snippet shows the markup as written.
- **History as tabs** (seen on dev.2): `historyTabs()` in `shared/` (pure, no wire change), a `SessionTabs` component in each app, and on the desktop a pop-out window (`session_view_open` and `session_configure` in `windows.rs`, route `#session/<id>/<tab>`). _After dev.2:_ the window opens 640x780, the pop-out is the handouts' expand icon, and the DM's transcript is a **Transcript** tab instead of a button.
- **Phone storyteller picker and DM notes:** built and unit-tested; **not yet tried on a phone**.
- **Phone menu, table switcher and Notes bar (0.6.7, 2026-12-02):** built and unit-tested (259 web tests); **not yet looked at on a phone**. Design and plan in `docs/superpowers/`.
- **`vtt-admin test ai|voice|reach|full`:** `ai` and `voice` were run on the VM (dev.2) and passed. `reach` found two faults in itself on its first real run (Cloudflare's 403 counted as a failure; the VM's split-horizon DNS answered with a private address); both are fixed _after dev.2_ along with the UDP echo proof, a node near the server, `--from`, CGNAT and router (UPnP/NAT-PMP) checks. **Those need one run on the VM on 0.6.4.** The UDP echo and the router lookup under Docker go through the `vtt-admin` wrapper and a host-network container; that path has been syntax-checked but not run.
- **Models named in `jobs`/`status`** (migration 0046): applied on the VM with dev.2.
- _After dev.2:_ handouts read larger; no "post it again" on a loot card in chat; and the download page takes `?dev=1` (the app opens it that way for a player on dev builds), served from `dev/downloads.json` written by `updates sync`. **Not yet seen on a real Linux `.deb`.**
- **Signing:** the local commits were re-signed before they were pushed.

## Typography and icons, the 0.6.3 to 0.6.7 polish (0.6.3), 2026-11-24: built, seen in the real apps by Andy (fonts and the phone web app), released as 0.6.3

Merged to `main` and released as 0.6.3; plan [2026-11-24-typography-and-icons.md](tracker/plans/2026-11-24-typography-and-icons.md), design [ICONOLOGY.md](architecture/ICONOLOGY.md). **Built and unit-tested; Andy looked at the fonts and the phone web app in the real apps on 2026-11-24 ("the fonts look great, and the web app finally feels right").** the 0.6.3 to 0.6.7 polish close still runs new screenshots and the full session 4 test.

- **`ui-kit/`** (`@vtt-chat-app/ui-kit`), a new workspace built like `shared/`. It holds the typography tokens, the Inter, Cinzel and Cormorant Garamond core fonts, and the per-language font table. The root workspace order now builds it before `web` (npm builds in listed order; the Docker web stage builds it too).
- **A font for every language:** 17 languages each have their own face (Common stays Inter); the client picks it from the language `key`, the wire `style` is only the fallback for a key a newer server adds. **No wire change.** A test ties every table entry to a real Fontsource file and an import, so a language added without a font fails the suite.
- **Both clients** use `languageTextStyle()` from ui-kit; the two copies of `languageFonts.ts`, the five old language fonts and the unused `@radix-ui/react-icons` are gone, and `LANGUAGE_STYLE_CSS` left `shared/`.
- **Size (measured 2026-11-24, after dropping the `.woff` copies):** `web/dist` 5.1 MB to **5.6 MB** and `panels-ui/dist` **4.6 MB**, with 26 `.woff2` faces in each and no `.woff`. Fontsource lists every face as both `.woff2` and `.woff` and Vite copied both (6.1 MB and 5.1 MB before); the `woff2Only()` plugin in `ui-kit/src/vite/` (used by both Vite configs) drops the `.woff` copy, because every browser and webview the app runs in reads WOFF2 and the app already needs far newer ones (`web/public/old-browser.js`). A browser downloads one file per face, only when it is first shown; the largest is Inter's latin-ext subset at 85 KB.
- **One icon vocabulary (Task 7):** the phone app's hand-copied icon path data (225 lines, 45 icons) is gone; `ui-kit` maps each name to the lucide icon the desktop app uses (`ICON`, `<Icon>`), and the sense and vital icons (`SENSE_ICON`, `VITAL_ICON`, `<SenseIcon>`, `<VitalIcon>`) are defined once instead of three times in each app. The old paths were compared with the installed lucide icons: 30 are byte-identical, the rest are the same shapes (rects and circles instead of paths), and `calendarPlus` moved a fraction of a pixel in a newer lucide.
- **Five fonts re-picked with Andy (2026-11-24):** after the first specimen, Gnomish, Halfling, Draconic, Undercommon and Druidic were judged too quiet, so each was chosen again from five Google Fonts candidates to carry a feeling: Special Elite (an engineer's typewriter), Patrick Hand (small, lively), Pirata One (menace and power), Spirax (otherworldly, still readable) and Dancing Script (flowing, forest). Pirata One is back as a language font; Marcellus, Quattrocento, Forum, Rosarivo and Caudex are out.
- **Tuned by eye (Task 6):** a rendered light and dark specimen of all 18 languages (`npm run fonts:specimen`) was used to nudge sizes; Andy's own review is part of the 0.6.3 to 0.6.7 polish close.
- **Not done yet:** the reading switches (Task 10), the icon audit and Game Icons (Tasks 8 and 9, 0.6.4), language spans (Task 11, 0.6.4). No icon screen has been looked at in a real window; the 0.6.3 to 0.6.7 polish close takes new screenshots.

## Chunking for a long session (C5), 2026-11-24: built, not yet re-validated on a real session

**Built, on branch `worktree-chunking-long-sessions`, following the plan at
[docs/tracker/plans/2026-11-23-chunking-long-sessions.md](../docs/tracker/plans/2026-11-23-chunking-long-sessions.md):**
a real token estimate (`ai/src/lib/tokenBudget.ts`) drives the condense loop instead of the old fixed
12,000-character cap; a new `ai.llm.context` operator setting tells the app a **remote** Ollama's real window
(2026-11-24: now `local` too, see below); a prompt that runs close to the configured window is logged;
chapter notes are now paced two at a time with progress logging, closing the lead found 2026-11-22 above.

**Not yet true: "exactly as it behaved before" on an unconfigured server.** The condense trigger is now a
token estimate of the notes alone (not the full assembled prompt — instructions, campaign memory, cues,
output), so on the unchanged 8,192-token default it condenses somewhat later than the old 12,000-character
cap did. The one real measurement so far (2026-11-22, below) already reached 98.6% of that window under the
_old_, tighter trigger — reason to treat this as a live risk, not a formality, before trusting a real session
against it.

**Known gaps, left open on purpose rather than guess-fixed in one pass** (full reasoning in the branch's own
review and ledger):

- The near-full-window warning does not fire for `local` (Ollama's native API reports no token usage back to
  the app) — only for Claude, OpenAI, and a remote OpenAI-compatible server.
- Campaign memory (`learn()` in `processRecording.ts`) still reads a session's full, uncondensed notes.
- The condense trigger measures the notes alone, not the assembled prompt with its instruction/memory/output
  overhead (the item above).

**Still to do before C5 can be marked met:** re-run session 4 (or an even longer one) against both a local and
a remote setup, and confirm the Ollama worker's own "truncated" indicator stays at 0 under the new trigger —
that run, not this code change by itself, is the real acceptance test.

## Quality validation (0.6) close-out, 2026-11-22 to 23: session 4 validated end to end; Andy accepts the rest

**v0.6.2 released and published 2026-11-22; the VM runs it.** Protocol unchanged at 4.

**Session 4 found and fixed a real bug, twice over.** The first live run of the extended (75-minute, 8-chapter) demo
session crashed on a fixture bug (`/dm` used where `/tell` was meant; fixed, and the live runner now logs a refused
composer line as a failed check instead of stopping the whole run). The retry completed, but every speaker's word
accuracy came back low (0.43–0.61) and glossary accuracy at 36%, which first looked like a Whisper problem and
wasn't: the session has a scripted mid-session pause, which correctly stopped every track's recording, but the test
harness's synthetic client never re-acknowledged the recording on resume (it only recognised a live `STARTED`
status as needing a fresh consent cue, never `RESUMED`), so the backend correctly refused to keep capturing anyone
— consent-first, working as designed. **Not a product bug**: the real app's cue-handling logic already treats a
live `Resumed` the same as `Started`, with its own test coverage. Fixed in the test harness
(`infra/records-smoke/e2e/client.ts`). Full story: [QUALITY-VALIDATION.md](architecture/QUALITY-VALIDATION.md#first-run-of-session-4-2026-11-22-remote-whisperollama-on-a-gpu-pc-v062-dev6).

**Re-run 2026-11-23 with the fix, full 75-minute session captured properly:** word accuracy 0.88–0.98, glossary
accuracy 78%, **29 of 30 planted facts** found in the scribe's notes (the one miss needs session 3's context, which
this standalone session-4 run never had). The retuned tale/brief/notes lengths ([RECORDING-AND-SUMMARIES.md](architecture/RECORDING-AND-SUMMARIES.md),
retuned 2026-11-22 after Andy read session 1 back) held up at full scale: a 254-word tale, a 235-word Chronicler's
brief, 3,174 words of notes for a real, full 10-chapter session. Andy, after reading the output: happy with the
tale and each hero's mini-story; the scribe's notes are "quite extensive" for this session specifically, but that's
chapter-count-driven (the per-chapter cap divides a fixed total budget by how many chapters there are; this
stress-test session has 8–10, a real session typically 3–4) and should come down on its own for real play.

**A real lead for the chunking work:** the 10 chapters' notes-taking calls fire concurrently (`Promise.all`,
`processRecording.ts`), and on a single-GPU remote Ollama this queues up and took about 13 minutes with _no
progress logging at all_ in between — long enough that the test harness's own 90-minute patience threshold gave
up and wrote its report mid-flight (an empty summaries file, "0 of 30 facts", a false alarm; re-collected once the
job actually finished). Not a hang, but worth pacing and giving visible progress once the chunking work starts.

**Five small UI fixes shipped** (from Andy using the app live during the validation run): a handout now opens in
its own titled window instead of replacing whatever was open (each handout gets its own window, sized small for
text and the old fixed size for a map, image or PDF — then retuned again, 480×260, after a second look); an action
line (`/do`) no longer repeats the character's name (the system doubled it, on top of the fixture's own convention
of naming them in the text); and per-player volume moved out of the rail's hover card into Settings → Players
only, where it already lived.

**A real, unconfirmed bug found live:** the desktop app's automatic Away (idle timer or screen lock) did not clear
itself when Andy came back (GNOME, Wayland). The logic in `away_watch.rs` reads correctly on its own and is
well-tested; the leading suspect is the idle probe's one long-lived D-Bus connection going stale (lock/unlock,
suspend/resume) and silently answering nothing forever after. Temporary diagnostic logging added
(`away-watch.log` in the app's data folder, commit `3fcd4d7`) to catch it in the act next time; needs a new dev
build on Andy's machine to take effect, and is not yet fixed.

**Andy's manual sweep, 2026-11-23 — accepted, issues to be treated as bugs if they arise rather than blocking:**
Cloud AI (Claude, OpenAI) untested against the real APIs but not a roadblock; OIDC untested here but built and
proven together with other apps before, expected to work; iOS Safari and Firefox work as expected; Windows Edge,
Firefox and Chrome all tested and work; the Linux AppImage works; the macOS Intel build works; Linux and Windows
audio both work; the Linux WebKitGTK "white box" render glitch (logged 2026-11-19) has not reoccurred. The app
itself: no performance or memory-leak issues over days of real use, and the soundboard works well.

**Where this leaves quality validation (0.6):** everything in [READINESS.md](READINESS.md) and the [quality validation (0.6) checklist](tracker/0.6-QUALITY-VALIDATION.md)
is closed or accepted except **chunking for a long session** (the design is written, not built — see
[QUALITY-VALIDATION.md](architecture/QUALITY-VALIDATION.md#fitting-a-long-session-in-the-models-window)), which
Andy confirms is the one remaining gate.

## Stocktake 2026-11-21: what is built, and what is not yet proven

Written when protocol 4 and storytelling (0.6.0 to 0.6.2) closed for building. "Proven" means it ran for real (a real server, real hardware or a real person), not that tests pass. Everything in the right-hand column is [quality validation (0.6)](tracker/0.6-QUALITY-VALIDATION.md) work, unless it names protocol 5 (0.7.x) (the next protocol bump).

| Area                                                                   | Proven                                                                                                                                                                           | Not yet proven (the gap)                                                                                                                                                                              |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install and operations (one-command install, `vtt-admin`, status page) | A blank Ubuntu VM behind Cloudflare; a second person's install (worked first time); backup and restore; a 90-minute soak; graceful shutdown; the update feed against live GitHub | An 8+ hour soak with churn; `kill -9` of the packaged backend                                                                                                                                         |
| Voice and the audio engine                                             | Two clients over LiveKit; echo cancellation and the noise filter on Windows (Andy, 2026-11-20); used on Linux and Windows                                                        | Latency, CPU and hour-long drift; Bluetooth and USB headsets; Linux (GNOME, KDE) and macOS parity; the Windows microphone clipping retest; the 400 % volume; the soundboard fed to the echo canceller |
| Recording and consent                                                  | Synthetic speech end to end (66 of 66 checks, 2026-11-12); a real recording with human voices; the restart drill                                                                 | A session of real length (30 to 60 minutes) through the whole pipeline, which no recording has been                                                                                                   |
| Whisper hearing names (glossary prompt, corrections)                   | Unit tests; an earlier name prompt measured _worse_ (93 % against 98 %), so the prompt is off by default                                                                         | Accuracy on real names in a long session; which `ai.transcription.glossary` setting to default to                                                                                                     |
| The scribe, the Chronicler, campaign memory, five storytellers         | Unit tests with fakes and in-memory stores; the 4B model's recall on the written vault session (24 to 26 of 26 facts, the model measurements (0.6.2))                            | A real or long session; memory across two sessions; each storyteller read; the Postgres queries and migrations 0042 and 0043                                                                          |
| Claude and OpenAI connectors                                           | A fake client in each (request shape, refusal, usage, fallback)                                                                                                                  | The real APIs: a real recording, cost against the provider's console, no key, no network. That OpenAI's current models reject sampling parameters is assumed, not seen                                |
| Table features (chat, whispers, loot, handouts, soundboard, schedule)  | Used by Andy on the real VM and apps; protocol 4 works with nothing broken (2026-11-20); a 39-check protocol 4 end-to-end test                                                   | DM Notes attachments and the PDF preview; the 0.6.1 sound deck (8 and 8, Unease, the new sounds) heard; the loot To confirm groups in a real window                                                   |
| The phone web app                                                      | An iPhone; a headless browser for every screen, light and dark (about 330 checks); the table page and Invite (20 checks)                                                         | A real phone for the table page, Invite and its QR code; Android; an old Safari for the old-browser notice                                                                                            |
| Desktop installers and updates                                         | Windows (the 0.5.3 to 0.5.4 update ran in place); used on Linux (the dev box)                                                                                                    | macOS Apple silicon and Intel (0.6.1 built both; nobody has opened either); the AppImage; `.rpm`; deep links on Windows and macOS                                                                     |
| Accounts and sign-in                                                   | Local accounts, codes, request to join, the Devices list; a fake OIDC provider                                                                                                   | OIDC against a real provider                                                                                                                                                                          |
| D&D Beyond                                                             | Live sheets: numbers, portrait, senses and subclasses (Andy, 2026-11-20)                                                                                                         | Reading a backstory (not built; protocol 5 (0.7.x))                                                                                                                                                   |
| Documentation                                                          | Operator and user guides kept true with each feature                                                                                                                             | The user guide's screenshots predate 0.6 and are redone in one go after the checks above                                                                                                              |

**Quality validation (0.6) progress (2026-11-21):** the reusable demo campaign (`infra/records-smoke/fixtures/campaign/`: three sessions of about 80 minutes in all, a 53-term glossary, 54 facts, 12 cross-session callbacks, 10 canaries) and its validator are built, with 9 tests (`node --test infra/records-smoke/campaign-fixture.test.ts`); the scripts have never been spoken or run against a server. The monitor, the report, the scoring and the runner (dry and live) are built ([QUALITY-VALIDATION.md](architecture/QUALITY-VALIDATION.md#the-monitor)) with 25 tests. The **dry run has been run against the VM** (idle: host CPU about 8 to 12 %, memory 1.4 GiB of 23.5, no errors, health latency about 20 ms). A **45-line live smoke run** passed on the local stack (accounts, campaign, late join and cue acknowledgement, real-time speech, chat, scenes, recording, processing, scoring, no canary leaked); the local stack runs old images, so its fact and memory scores mean nothing. **Not run:** a full three-session live run.

**Designed or asked for and not built.** Step H, memory folded into the glossary with a lore-import pipeline (campaign memory (0.8.0), 0.8.0; needs the wire; D&D Beyond backstories parked 2026-11-24 because they need a login). Not decided and needing the wire if built: polyglot masking, web push (the Admin quick-access screen was dropped 2026-12-18: the CLI is the console) (protocol 5 (0.7.x) lists them). Needing no wire change and waiting for Andy: portrait art for the five storytellers, a shouts clip for the deck, the phone app's storyteller picker and DM Notes, the loot tick on the desktop chat card, a spoken consent cue (the cues are synthesised tones), `vtt-admin status` naming the model a job used, the Anthropic Batch API (the Claude connector is synchronous). Ideas, not scheduled: signed Linux package repositories (campaign memory (0.8.0)) and a self-signed certificate the app can pin (the package repositories idea).

## Built 2026-11-20 for 0.6.1-dev.3 (not yet seen in a real window)

**The phone app's table page, Invite (with a QR code) and Leave**, checked in a real headless browser against a rebuilt local stack, light and dark, as a DM and as a player (`web/e2e/campaign-screens.mjs`, 20 checks; screenshots looked at). **An old browser notice** over the natural 1 picture (`web/public/old-browser.js`, plain ES5; its logic is unit-tested against pretend browsers; not yet seen in a real old Safari). **A macOS Intel build** in the release workflow (native Intel runner; **unproven until it builds**), the Intel download on the join page, the update sync unchanged for the three required platforms. **The protocol 4 end-to-end test**, `infra/records-smoke/protocol4-e2e.ts`: 39 of 39 against the local smoke stack on a rebuilt backend image. A wide or tall PDF scrolls and pans; the To confirm list groups into Mine and Party stash; dependency updates.

## Verified 2026-11-20 on 0.6.0, and built for 0.6.1-dev.1

**Verified by Andy on the real VM and apps:** protocol 4 works with nothing broken; the phone web app works; scenes work; the history screen works. Echo cancellation and noise filtering work very well on Windows with a microphone beside the speakers. A 42-second Windows recording went through the whole records pipeline: the transcript was word-for-word right and the tale, DM brief and scribe notes were produced. **Found:** that recording clips (peaks at full scale in 21 of 38 seconds, speech near -15 dBFS RMS), most likely automatic gain stacking on a hot microphone level (not yet confirmed). The bard added a closing line nobody said; Andy says that is fine, since in a tale creativity beats accuracy.

**Built, not yet heard or seen in a real window (0.6.1-dev.1 and -dev.2):** the sound deck changes (8 and 8, temporary scenes), the Unease board, the new dungeon sounds and random layers, the storyteller dropdown with its operator controls (length, content, per-storyteller switches), the To confirm groups, smaller loot buttons, updated dependencies. All covered by tests, run against real Postgres and Valkey (821 backend, 233 ai, 382 app, 210 phone, 122 shared, plus Rust and the installer's own checks); none run in a real window yet.

## Built 2026-11-19 for 0.6.0: protocol 4, loot re-drop and "added to my sheet" (branch `stage-11-protocol-4`)

Protocol 4 (0.6.0) items 1 and 2. `PROTOCOL_VERSION` is now **4** (`shared`, `consts.rs`, `protocol.contract.json`), so a 0.5 app and a 0.6 server do not match.

| What                                                                                                                                                              | State                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Re-drop: `POST /loot/:id/redrop`, DM only, unclaimed only; the card moves (drop time = now); `loot.redropped`                                                     | Built; route tests on memory and real Postgres; desktop card model tested                                                                  |
| Confirmed flag: `POST /loot/:id/confirm`, per item, per split share, resets on every move, hidden from the DM; `loot.confirmed` to the people who may see it      | Built; route tests on both stores; shared rules (`needsConfirming`, `canConfirm`) tested                                                   |
| `loot_given` notification when the DM gives an item (stored, pop-up in the desktop app under the table setting)                                                   | Built; the Rust classifier is tested, the server side is wired but has **no route test** (the loot tests run without the schedule service) |
| Both apps: To confirm filter (players' default), the tick on loot rows, the count on the inventory icon (desktop) and Loot tab (phone web), Post again for the DM | Built and type-checked. **Not run in a real window or on a phone**; the desktop chat card has no tick (only the inventory window does)     |

## Built 2026-11-19 for 0.6.0: soundboard, volume, bard, off-site notice, records vocabulary

| What                                                                                                                                                                                                                                                                                                                                                                                   | State                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Soundboard (item 3): live stinger and scene level sliders on the deck rows; no wire change                                                                                                                                                                                                                                                                                             | Built; mixer and engine unit tests. **Never heard with real audio**                                                                                                                                                                                                                                                   |
| Settings → Players (everyone): per-person volume up to 400 %, saved by account on that machine; the DM keeps the link graphs                                                                                                                                                                                                                                                           | Built; panel tests, Rust mixer clamp test. **Not run in a real window; 400 % never heard** (a soft limiter keeps the sum below full scale)                                                                                                                                                                            |
| Bard persona per campaign (item 4): `campaigns.bard` (migration 0040), `PATCH /api/campaigns/:id {bard}`, picker in the desktop Campaign tab                                                                                                                                                                                                                                           | Built; route test on memory and Postgres. **Desktop only: the phone app has no setting yet.** Does nothing to the tale until storytelling (0.6.2)                                                                                                                                                                     |
| Off-site notice (item 7): `processing` on `recording.status`, `recording.state` and `/api/status`, from the AI settings by the own-network rule                                                                                                                                                                                                                                        | Built; rule and hub tests; the desktop shows tooltip and an amber cloud icon when off-site; status page row. **Not seen in a real window**                                                                                                                                                                            |
| Records vocabulary (item 8): `shared/src/types/records.ts` (summary kinds, order, labels, who reads each) used by server, desktop and phone                                                                                                                                                                                                                                            | Built; existing access tests pass unchanged                                                                                                                                                                                                                                                                           |
| DM Notes and glossary (items 5, 6): migration 0041, `/api/campaigns/:id/gm/notes[/files]` and `/gm/glossary`, DM-only at the API; attachments are ordinary media files (sweeper-safe, in the campaign export); `GM_NOTES_MAX_MB`                                                                                                                                                       | Built; 10 route tests on memory and Postgres (player, outsider and anonymous refused on every route). Desktop window (notes, heading sidebar, attachments with preview, glossary) type-checked, helpers unit-tested. **Never opened in a real window; PDF preview and link opening untested; the phone app has none** |
| the glossary into Whisper (0.6.2) to G (server only; `0.6.2-dev.2`): glossary into Whisper's prompt and corrections after transcription (`ai/src/lib/vocabulary.ts`), structured scribe notes with a retry ladder (`notes.ts`), the Chronicler brief, five storytellers with tale length and content, and campaign memory (migration 0042, `vtt-admin memory`, in the campaign export) | Built, unit-tested on memory stores; the Postgres queries and migration are untested without a database. **Not run on a real session:** the 4B model's layouts and memory format, Whisper name accuracy, memory across two sessions                                                                                   |
| Characters (items 10, 11, 12a, 12): the linked sheet on the roster's `character`; `sheet.senses` and `sheet.classes` (with subclass) from D&D Beyond; chips and a Details popup in both apps; `DELETE /characters/:id`; `POST /characters` takes `sourceUrl` and reads the sheet first                                                                                                 | Built; sheet parsing, delete and create-linked service tests, roster test, access matrix. **Senses and subclasses confirmed against live D&D Beyond sheets** (Andy, 2026-11-20)                                                                                                                                       |

**Found while doing this:** the `sound_upload` command was missing from the app's allow-list, so **My sounds uploads were refused in 0.5.4**; a Rust test (`every_registered_command_is_allowed_to_the_panels`) already failed on `main` and nobody ran it. Fixed on this branch (f78e3f2); ships with 0.6.x (no 0.5.5, Andy, 2026-11-19).

## Built 2026-11-18 for 0.5.5: the character screens, and the D&D Beyond portrait (on `main`)

Andy's feedback from the first real D&D Beyond link on the VM (the sync works; the screen was too busy and the portrait
never imported). **No wire change** (protocol stays 3); the changes that need one are protocol 4 (0.6.0) items 10 to 12.

- **Portrait import fixed.** Found by fetching the test sheet's portrait: D&D Beyond ignores `?width=` and serves a 1.9 MB
  PNG, over the 256 KB limit, so every import was silently skipped. The server now downloads up to 8 MB and shrinks it to a
  256-pixel WebP with `sharp`; a failed import retries on the next sync; the sheet's portrait always wins while linked and
  the server refuses to change it (409). _Tested:_ a noisy 900 px image shrinks to 256 px under the limit; the retry; the 409. _Not yet run:_ on the VM's real sheet (it needs the new server image).
- **Both apps' character screens redone** (switcher row, tiles, icon buttons, D&D Beyond first when the sync is on).
  _Tested:_ the shared helpers and the add-a-character steps (create then link, the retry reusing the placeholder, by-hand
  fill-in), type-check and lint. _Seen:_ the phone web components rendered in headless Chromium in the light theme only.
  _Not seen:_ the dark theme, the desktop panels (they only run inside Tauri), a real phone, or any of it against the live
  server.

## Built 2026-11-18 for 0.5.4: clean-up rules, characters, your own sounds (on `main`)

Andy's request after 0.5.3. **No wire change** (protocol stays 3): every route already existed, or the change is a
refusal or a worker job behind an existing one.

- **Campaign export/import** ([CAMPAIGN-EXPORT](architecture/CAMPAIGN-EXPORT.md)). Tested on Postgres: a round trip after a delete (same ids, files, members), `--as-new` copy, placeholder accounts, rollback on a bad file, and a test that fails when a new table hangs off a campaign without being listed. _Not yet run:_ on the real VM, with a real campaign's handout files.
- **Deletion rules.** The DM can no longer delete audio (`POST …/audio/delete` answers 403). Deleting a session is for a
  short test session only (under 30 minutes, `DM_DELETE_MAX_MINUTES`), shown only with dev builds on, and now queues a
  `delete-recording` worker job that removes the audio files and then the recording. _Tested:_ handler (fakes),
  routes (memory and Postgres), the desktop rule. _Not yet run:_ the job on a real worker with real audio files.
- **Operator clean-up.** `vtt-admin campaign list|delete`, `recording delete`; a `HandoutMediaSweeper` removes handout
  pictures and PDFs no handout uses (a deleted campaign leaves them). There was **no campaign deletion at all before**.
  _Tested:_ store contract on memory and Postgres, CLI with a simulated worker, the sweeper, and a Postgres test that a
  campaign's cascade leaves files for the sweeper. _Not yet run:_ `campaign delete` against the real VM.
- **Characters.** A linked D&D Beyond character's name, race, class and level are read-only (server 409 and both apps);
  the desktop shows the D&D Beyond box when the sync is off; the phone web app has **My characters**. _Tested:_ the
  server rule; the shared helpers moved to `shared` with their tests. _Built and type-checked, **not seen in a browser**:_ the
  web screens. **Not run against a real sheet: the D&D Beyond sync has never been** (waiting on a public share link from Andy
  and the operator turning `DDB_SYNC=1` on for the VM).
- **Your own sounds.** New Rust command `sound_upload`, a pure helper with tests, and the **My sounds** tab. _Tested:_
  the path builder (Rust), the helper. _Not yet seen working:_ an actual upload and playback from the app.
- **Single sign-on button** on the web login form when the server has OIDC (it was reachable nowhere a player looks).
  _Tested:_ type-check only; OIDC itself has only been tried against a fake provider.

## Built 2026-11-17: loot management and chat history, 0.5.x part (branch `loot-chat-history`)

The 0.5.4 integrations "Loot management and chat history", parts 1 to 3. No wire change (protocol stays). Plan:
`docs/tracker/plans/2026-11-17-loot-and-chat-history.md`.

- **Built and tested:** snapshot chat from Postgres (a restart test in `realtime.test.ts`); player loot
  visibility and party take/return (`lootRoutes.test.ts`, run on memory **and** real Postgres, including a
  two-player race for one stash item); the new filters and actions (`shared`); desktop scroll-up paging,
  same-millisecond ordering, and card rebuild (panels-ui unit tests); the web Give list's labels.
- **Seen in a render** (headless Chromium + the stand-in for Rust, against the smoke stack): the DM's and a
  player's loot panel opening on Available with the new filters, the Give menu (avatar, character, player),
  and the chat cards' buttons beside the arrow.
- **Not yet seen working:** scrolling up for older chat (the scroll position kept while older lines load),
  the fade-out, and cards coming back after a real server restart. They need the new server and the app
  clicked by hand: check on the test VM with the dev build.
- **Loot on the recording timeline (dev.2):** `capture.onLoot` → `loot` events (migration 0038, tested on
  Postgres) → `(loot)` cues; the brief gets the full record, the tale the notable items (unit tests on the cue
  text, notability and the three prompts). **Not yet run through a real model**: check a recorded session on the VM.
- **Known limits:** after a restart, a player's chat cannot rebuild the card of an item another player
  now holds; a handout's rebuilt card is placed by when it was made; removed loot is not rebuilt.
- **Pre-existing, unrelated:** with `TEST_DATABASE_URL` set, `store.contract.test.ts` "migrate applies on
  an empty schema" fails on `main` too (it lists 33 migrations; there are 37).

## The 0.5 hardening, 2026-11-16: idle CPU and the one-shot containers (branch `stage-9-hardening`, 0.5.2)

**Built and checked on the dev PC** (local images, the `vtt-smoke` stack with the GPU override, and a throwaway project with new
volumes and tiny models):

- **Idle CPU.** Measured on the real VM first (read-only): about half a core, nearly all of it Docker health-check commands and
  the daemon launching them ([the table](architecture/DEPLOYMENT-AND-TRANSPORT.md#start-up-and-idle-cost)). After the change,
  on the dev PC: 43 → 6 health-check commands a minute; containers 5.7% → 2.4% of a core.
  **On the VM (2026-11-16, `0.5.1-dev.2` installed with the installer as an update):** containers 26.7% → 6.4% of a core, the
  whole machine 52.8% → 34 to 37%. The Docker daemon's own 27% did not move: a profile shows it is a host monitoring agent
  listing and inspecting 52 images every 30 s, not the health checks (same link).
- **No one-shot containers.** A fresh stack (`postgres valkey backend worker whisper ollama`) was healthy in 6 s; the Whisper
  model and the summary model then downloaded in the background and `vtt-admin status` printed `local AI   summary model ready,
Whisper ready`. New volumes came up owned by uid 1000 (media) and 1001 (recordings); a file written as Egress's user was
  deleted by the worker. With model names that do not exist the stack still started, `vtt-admin status` printed `FAIL local AI`
  with the reason, `/api/status` reported `summary model` down, and a `docker stop` of the retrying Whisper container returned at once.
- **Upgrade in place.** `up -d --wait --remove-orphans` on the existing dev stack removed the four old one-shots and came up
  healthy in 26 s on the existing volumes, including the CUDA Whisper image (whose health check falls back to python3).
- **Backup and restore.** `backup.sh --audio` on the dev stack (182 media and 112 recording entries), restored into new volumes
  with the right owners. The full `restore.sh` (database included) was not rerun.

- **A whole records job, and a shipped bug it found.** `infra/records-smoke/compose-e2e.ts` on the upgraded dev stack first
  scored 28 of 46: every transcription failed with "Invalid request". Not from this branch: since 0.4.3 the worker's
  long-timeout fetch (`longFetch`, the `undici` package) was handed Node's built-in `FormData`, did not recognise it, and sent
  the text `[object FormData]` in place of the audio. The published `0.5.1-dev.1` worker on the VM does the same (checked
  with a loopback request; no recording had been processed there since). Fixed by sending the form as bytes
  (`ai/src/lib/providers/openaiCompat.ts`), with a test that goes through the real default fetch to a local server. Rerun:
  **46 of 46**, including the worker killed mid-job, on the worker running as uid 1001.

- **Whisper and summaries on CPU (2026-11-16).** Measured, then changed: fitted `audio_ctx` for the local Whisper, OpenBLAS in the
  no-AVX image, `small.en` and `qwen3.5:4b` as CPU defaults ([tables](architecture/RECORDING-AND-SUMMARIES.md)). The OpenBLAS image was
  run on the VM's Xeon as a throwaway container (1.68× the audio on a table-like track; the 0.5.1 image and defaults took 19.3×). **Not yet run:** a whole records job on these
  defaults; the published no-AVX image (it builds in CI on the next tag); the scribe and bard on a long transcript (several pieces, notes shortened before the tale), which no test recording is long enough to exercise with a real model.
- **Step A: models and sampling (2026-11-17).** Measured, then changed: every summary request now carries its role's sampling
  (scribe temperature 0.2, bard 0.7, no presence penalty); the models' own defaults wrecked long notes (9–11 of 26 facts, now 24–26).
  `medium.en` and `qwen3.5:9b` stay optional, the defaults stay `small.en` and `qwen3.5:4b`; a CPU without AVX cannot run the
  summary model in useful time ([Step A](architecture/RECORDING-AND-SUMMARIES.md)). Measured on a GPU and the VM's Ollama
  directly; **not yet run:** a whole records job with the new sampling, and a real multi-hour session.
- **Who reads what, and container hardening (2026-11-17).** Players read the tales; the DM also gets the scribe's
  notes; the transcript is DM-only at the API and shown by the desktop app only with dev builds on. Containers drop
  capabilities, Whisper/Ollama/cloudflared are pinned, the installer writes HSTS after a real certificate. Unit and route
  tests pass; the hardened stack ran on the dev PC (GPU override). **Not yet run:** the hardened stack on the VM (CPU
  Whisper image, an existing install's volumes), the installer's HSTS step on a real domain, and the desktop app's
  dev-builds gate seen in a real window.
- **Scribe and bard (2026-11-16).** Summaries are two passes: notes once per stretch of recording, then every summary from the notes
  (`ai/src/lib/prompts.ts`, `summarise.ts`). Unit-tested; read by Claude on two short scenes with real models on CPU.

**Confirmed on the VM the same day:** with the old images pruned and the agent polling every 5 min, the whole machine idles at 8.8% of one core (was 52.8%).

**UNVERIFIED:** the image cleanup in a real update (unit-tested, and tried on throwaway tags); a records job on the VM since the update; a records job that arrives _while_ a model is downloading (unit-tested
only); the compatibility Whisper image (`compose.compat.yml`) with the new entrypoint; a real multi-GB pull over a slow line
(the stall rule is unit-tested); Docker Engine older than 25 (the installer refuses; not tried).

## Rehearsed 2026-11-13: the "second person" deploy from the docs, a backup/restore drill and a 90-minute server soak

An agent standing in for the second operator followed [OPERATOR-GUIDE.md](guides/OPERATOR-GUIDE.md) literally on this machine,
in its own Compose project (`vtt-rehearsal`, own volumes, a scratch copy of `infra/compose` from `git archive`, no `.env`),
with the dev `vtt-smoke` stack stopped (not removed) meanwhile and started again afterwards. **This is a stand-in, not the
The server core done-when**: it was the same machine and the same author's docs. Still needing a real VM: DNS, a Let's Encrypt certificate,
UDP voice from another network, and a human who has not read the code.

**Install from the published images (`v0.4.0-dev.5`, pulled from GHCR).** `setup.sh` -> `pull` -> `up -d --wait` -> `vtt-admin user create` ->
sign in in the browser path with a short code (HttpOnly `__Host-` cookie, CSRF origin check answered 403 to a foreign origin) ->
campaign, invite, a second account through the join/register path -> WebSocket chat both directions (cookie upgrade and `auth` frame),
a whisper, `/say`, `/ooc` -> a LiveKit room join over `wss://localhost/livekit` through Caddy (Node SDK; needs the CA in `SSL_CERT_FILE`) ->
`vtt-admin status/settings/updates/storage`. Request-to-join (and the directory) is not in dev.5; it passed on the local build `vtt-local/...:e2e` (HEAD of 2026-11-12), also
proving an upgrade from dev.5's database (migrations 0027 to 0029 applied over existing data).

**Deviations found and fixed** (docs, scripts, compose):

| Found                                                                                                                                                                                      | Fix                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setup.sh` pinned `VTT_VERSION=0.4` (Cargo line); only dev tags exist, so `docker compose pull` failed `not found`                                                                         | `setup.sh` pins a dev tag exactly (newest git tag), honours `VTT_VERSION=` from the environment, prints the version; guide and README explain it                       |
| Valkey's host port 6379 and the backend's 3000 were taken: `up` failed with `address already in use`, nothing in the guide                                                                 | `setup.sh` picks free loopback ports (`VALKEY_HOST_PORT`, `BACKEND_PORT`) and warns when 80/443/7880/7881 are busy; troubleshooting rows added; `setup.test.sh`        |
| Guide section 3 said `docker compose up -d --build` (builds from source) while the README says pull; section 10 likewise                                                                   | both lead with `docker compose pull`; building is the stated alternative                                                                                               |
| Guide said `/api/health` returns `{"ok":true,...}`; it returns `{"status":"ok"}`                                                                                                           | fixed                                                                                                                                                                  |
| First-account step only described the desktop app (an operator may have none yet)                                                                                                          | the browser path (front page, "I have a sign-in code") added                                                                                                           |
| `restore.sh` left Valkey's replay buffer: a client reconnecting after an in-place restore was replayed a chat line the restored database no longer had (reproduced, then fixed and re-run) | `restore.sh` deletes the backend's `replay:*` keys (not LiveKit's) so clients get a snapshot                                                                           |
| `backups/` (holds secrets) was not git-ignored                                                                                                                                             | `.gitignore`                                                                                                                                                           |
| `backup.sh` printed Compose noise and recorded no version                                                                                                                                  | quiet, and `MANIFEST.txt` now has the image version and schema                                                                                                         |
| Stopping or restarting the backend took 10 s (Node as PID 1 ignores SIGTERM, there is no handler)                                                                                          | `init: true` on the backend service (restart now sub-second). A real SIGTERM handler (close sockets with 1001, finish writes) is backend code and is left to its owner |

**Understood, not bugs:** `vtt-admin storage` says `cannot read /out` without the records profile; `updates sync` says `offering no release` because the dev.5 GitHub release has no Linux installers (the sync waits for all three platforms; reproduced even with `UPDATES_INCLUDE_DEV=1`).

**Backup/restore drill.** Recognisable data (3 accounts, 2 campaigns, 14 chat lines incl. a whisper, 2 handouts with an uploaded PNG, a scheduled session with an RSVP, a profile edit, two settings) -> `backup.sh` (12 KB database, 2 KB media; a drill with `--audio` also) -> `down -v` of the project -> a **new bundle directory with no `.env`** -> `restore.sh <folder> --yes --with-config` (23 s) -> row counts identical, passwords sign in, history and whisper present, handout bytes identical (sha256), RSVP and settings back. In-place restore: a session from before the backup still works, one made after is signed out, post-backup chat gone, replay buffer cleared, `--audio` files replaced (planted file removed, backed-up file restored byte for byte). Notes: with `localhost` Caddy generates a new CA on a new machine (re-trust it; its volume is not backed up); not tested with large real recordings.

**Soak (90 minutes, published-path stack running the `e2e` build, six clients over `wss://` through Caddy).** About 1.25 lines/s: 6756 chat lines
(919 whispers, 624 quick-command RSVPs), presence and voice-state frames, 505 deliberate disconnect/reconnects (each client about once a minute), two recording
start/stop cycles with consent acks (no Egress on this stack: the state machine ran, no tracks), one burst of 15 lines (6 refused `rate_limited`, as designed), and a forced
`docker compose restart backend` at minute 45 during the second recording.

| Measure                                            | Result                                                                                                                                                                                                                      |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lines persisted                                    | 6753 of 6756; the 3 missing were in flight at the restart (no echo to the sender, not in the database): a client should keep unconfirmed lines and retry                                                                    |
| Lines missing at any client after reconnect/resume | 0 (all six clients, every public line sent after they first connected)                                                                                                                                                      |
| Duplicate chat frames                              | 3 duplicate frames (one client) and 2 sequence regressions, not traced further (most likely a replay overlapping a live frame at a reconnect; the frames carry the same `id`, so a client that dedupes by id is unaffected) |
| Resume path                                        | 509 resumes, 6 snapshots (the initial connects); the epoch survived the restart because the replay buffer lives in Valkey                                                                                                   |
| Whisper leaks to a third party                     | 0                                                                                                                                                                                                                           |
| Round trip (send to own echo)                      | median 13 ms, p95 15 ms, p99 19 ms, max 1027 ms (restart)                                                                                                                                                                   |
| Backend RSS                                        | 105.6 MB (first 5 samples) to 106.0 MB (last 5); range 102.6 to 144.9 MB; docker memory 50 to 47 MiB: no growth                                                                                                             |
| Open file descriptors / threads                    | 21 to 38 / 11 constant: no leak                                                                                                                                                                                             |
| Valkey used memory                                 | 1.4 to 1.55 MiB, flat after the first minutes (bounded replay buffer)                                                                                                                                                       |
| Postgres connections / backend CPU                 | 2 to 11 / about 0 to 3 % idle, peak 76 % during the restart                                                                                                                                                                 |
| Errors in the backend log                          | 0; `auth.revoked` 0                                                                                                                                                                                                         |
| Chat retention                                     | 5000 lines per campaign (pruning ran as designed; the verifier polled the table every 3 minutes)                                                                                                                            |

**Findings for the backend owner (not fixed here):** (1) a restart during a recording marks it `failed` ("interrupted by a restart"; 0 tracks): the DM must start a new one, and the players' timer
ends; documented behaviour should say so. (2) No SIGTERM handler (worked around in Compose). (3) The 3 in-flight lines above: the server assigns the id, so a retry after a reconnect cannot be deduplicated server-side (SYNC-PROTOCOL says the client-generated `id` dedupes retried sends; the hub uses a fresh UUID).
Disk used by the rehearsal: about 80 MB of unique image layers (the published backend image; the rest was already present) plus about 100 MB of scratch files, all in the session's scratch directory; volumes removed with `down -v`.

## Ran against the real thing 2026-11-12: recording + AI end to end on the Compose stack

The records profile ran for the first time on the local Compose stack (`vtt-smoke`, GPU override, GTX 1080), driven
by the new **`infra/records-smoke/compose-e2e.ts`**: real WebSocket clients, real LiveKit participants (Node SDK,
`wss://` through Caddy) speaking synthetic TTS speech, the real recording API and consent acks, Egress, the Postgres
job queue, the worker, Whisper and Ollama, checked through the Records API. **66/66 checks passed** (one run needed a
test fix: two search checks ran against the wrong recording). Numbers and chosen defaults:
[RECORDING-AND-SUMMARIES.md](architecture/RECORDING-AND-SUMMARIES.md#verified-on-the-compose-stack-2026-11-12).

| Verified live                                                                                                | How                                  |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Consent: all apps ack; a late joiner is not captured before acking; nothing captured while paused            | transcript checks                    |
| Speaker attribution (per-speaker accuracy 0.97–1.00), typed IC lines (chat, `/say`, `/do`) in the transcript | API, as a player                     |
| `/ooc`, `/late`, `/dm`, `/tell` absent from transcript, summaries and search                                 | unique marker words                  |
| Session, DM-only, chapter and character summaries; DM-only never served to a player                          | detail, list, search                 |
| Durable queue: worker `docker compose kill`ed mid-job, job completed on attempt 2                            | `jobs.attempts`                      |
| Remote-AI fallback: unreachable transcription URL → local Whisper after 20 s                                 | worker log                           |
| Restart recovery with a real container recreate mid-recording (egresses stopped, audio processed)            | backend log (happened by accident)   |
| GPU freed when idle (Whisper idle front, Ollama keep-alive)                                                  | `nvidia-smi` back to desktop ~1.1 GB |

**Bugs and gaps found and fixed:** only session and DM-only summaries existed (chapter and character summaries built,
migration 0029); typed lines reached summaries and search but not `GET …/transcript` (now merged, marked `typed`);
Qwen3-style models would think aloud into the summary (`think: false` + `<think>` stripped); `compose.yml` pointed at a
`compose.gpu.yml` that did not exist (written; Whisper CUDA build moved to `infra/compose/`, with an idle front that frees
VRAM); whisper and egress had no healthchecks (the worker waited only for "started"); Ollama kept models loaded 5 min
(now `OLLAMA_KEEP_ALIVE`, default 2m); the chat line's kind was dropped on the way to the timeline (now kept; worker and
search refuse `ooc` again — defence in depth).

**Still unverified:** real human voices, noise, echo and crosstalk; a real multi-hour session (map-reduce path); the Rust
desktop client and phone app as the recorded clients; a CPU-only server end to end; a fresh-VM install by someone else.

## Verified 2026-11-14: scene cues and chapters on the Compose stack

Migration `0032_recording_cues` applied to the smoke database, and `compose-e2e.ts` passed 45 of 45 with a new scene step: the
DM started a scene ("The Drowned Vault") mid-recording; the scene is a marker in the transcript and an event on the timeline,
the second chapter is titled with it, and that chapter's summary carries the scene name. Postgres-backed suites pass (backend
690, ai 183). **Caveat seen in the run:** the scene started 16 seconds in, with under a minute of speech before the pause,
so the short-chapter rule folded it and it did not split a chapter by itself; the chapter that began at the resume
inherited its name. **Not verified:** whether a real model (qwen3:8b) uses the cues faithfully rather than over-reading
them (the run records whether a summary names the scene as a metric); the DM's app reporting a voice change against a real
DM app; the History scene dividers on screen.

## Verified 2026-11-12: the web UI in a real browser; protocol and session hardening

Headless Chromium drove the built web UI (Home, Download, Full app, Status, the `/app` web chat) against the local smoke
stack, in light and dark, at 1000x800 and 390x844 touch-mobile, with a DM and a player in two browser contexts
(`web/e2e/ui-smoke.mjs`, about 330 checks; rerun it after UI changes).

- **Verified working:** the sign-in code flow, sign-out and the nav rules; the Home hand-off and the connect code with its
  countdown; the download tabs, per-format steps and the copy button; every chat command and the autocomplete (keyboard,
  typo warning), whispers reaching only their two people, and `/late` setting the RSVP; the members rail (presence,
  hover, tap, Escape, popout size); the menu, the 640px layout and no page scroll; the whole join-request cycle (request,
  withdraw, approve, decline, Allow join on and off, about 12 to 17 seconds to reach the requester by polling);
  `/full-app`, `/status`, focus order and basic accessibility.
- **Found and fixed:** Enter did not send on desktop, the RSVP choice was invisible to assistive tech, the rail ignored
  live presence, the join message box kept old text, the sign-in header clipped on phones, repeated top-level headings
  and an autofocused invite box, a plain-text 404 page, an expired cookie leaving a tab retrying forever, and a sign-out
  that flipped before the server answered.
- **Built and unit-tested:** the WebSocket protocol check (`update_required`, close 4400), the wire-contract guard
  (`npm test` fails on an unrecorded wire change; `npm run protocol:update`), and the `via` field that lets both apps say
  "On the web (chat only)".
- **Account page verified 2026-11-13** (about 40 checks): the profile name and picture, signing out another device and all
  others (the dead session really is dead), setting and changing the password and the mismatch refusal. With it the
  full suite passes (about 330 checks across 9 flows). Running every flow back to back trips the sign-in rate limit (10
  code redemptions per 15 minutes per address); restart the backend between batches, as `web/e2e/README.md` says.
- **Not covered:** the new-account consent step in the browser, voice, the Tauri desktop app (including the app against a
  genuinely mismatched server), real touch hardware, real download links, and a real cookie expiry mid-session.

## Built 2026-11-11, later: the web app, chat commands, cookie sessions (0.4, dev.1 to dev.4)

What exists, and **how far each piece has been checked** (U = unit tests, B = measured in headless Chromium against the
local Compose stack, A = Andy tried it locally, none = not yet).

| Piece                                                                                                          | Checked                                                                                                          |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Landing page, `/download`, `/full-app`, shared 640px frame and Default palette (web and status)                | U, B (no horizontal overflow at 400, 640, 700, 1000px; light and dark); A (Home, download, web chat screenshots) |
| Browser cookie sessions (`__Host-`, HttpOnly, sliding by the offline limit, Origin checks, WebSocket upgrade)  | U (backend, web); curl against the stack (cookie set, `/me`, CSRF 403, Bearer unchanged); A (sign-in, chat)      |
| Visitor sign-up requests, short admin codes, starter campaign for the first Admin                              | U; curl for sign-up and approve; A (the starter campaign appeared)                                               |
| Gated downloads; update sync records installers and waits for all three platforms                              | U; against live GitHub (found and fixed the half-uploaded-release case)                                          |
| Chat commands: shared parser, server kind and language, OOC kept out of the record, both composers             | U (shared 66, backend, web, panels, Rust); **not seen in a running app or browser**                              |
| Web chat: members rail, popout, burger menu, promo button, icon tabs, copy buttons                             | U (pure helpers), B (screenshots); hover and tap behaviour **not tried**                                         |
| Desktop: connect screen in the web look, version warning, system CA store, Default theme, Settings reorganised | U; Andy ran the app from source and connected through the browser; the rest **not seen in a window**             |
| App and server version check                                                                                   | U; Andy saw "App 0.4.0 · Server 0.4.0-dev.3" in Settings                                                         |

**Not verified, in priority order:** a real phone and iOS Safari; deep links on Windows, macOS and the AppImage; voice over
`https://localhost` with the trusted CA; the chat commands and the RSVP side effect against a live table; the members popout's
hover and touch behaviour; tooltips; the 520 to 699px width range; the dev.3 and dev.4 Release workflows (installers).

**Known gaps:** an expired cookie in an open web chat tab retries quietly and does not sign the tab out; two simultaneous
first-Admin sign-ins in separate processes could in theory create two starter campaigns (an advisory lock would close it);
`ai/` could also skip OOC events as defence in depth (the server already filters them); a request-to-join flow for
people without a campaign is undecided.

## Built 2026-11-11: browser-only app sign-in (0.4, `PROTOCOL_VERSION` 2)

Design: [APP-SIGN-IN.md](architecture/APP-SIGN-IN.md). Built from the join page to the app's Connect screen.

| Feature                                                                                                                                                                      | Verified how                                                                                                                                                                                                                                                                                                                          | Still needs                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Link codes (`POST /api/auth/link-codes`, redeem) and device requests (start, describe, approve, poll; migrations 0024 and 0025); consent enforced on link codes and approval | backend tests on the memory store (and Postgres where `TEST_DATABASE_URL` is set); once, an automated script (not committed) drove the whole server flow over real HTTP against the built backend on the memory store: register, link code issue/redeem/reuse, device start/poll/describe/approve, single delivery, `/connect` served | the Postgres-only migration run in CI; the player's real address reaching the backend through Caddy under Compose (`TRUST_PROXY`, unit-tested only) |
| Join page Connect step (deep link, typed code, countdown) and `/connect` approval page                                                                                       | web unit tests; builds                                                                                                                                                                                                                                                                                                                | a real phone scanning the app's QR; the page in a real browser end to end                                                                           |
| App commands (`account_device_*`, `account_connect_with_code`, `account_open_connect`, `take_pending_connect`, `dev_signin_enabled`) and the `deeplink:connect` event        | Rust unit tests; clippy                                                                                                                                                                                                                                                                                                               | the Tauri capability (ACL) entries for the new commands in a real app; **a real-app run of the Connect flow**                                       |
| Panels Connect screen; `VTT_DEV_SIGNIN` developer block                                                                                                                      | panel unit tests                                                                                                                                                                                                                                                                                                                      | clicking through it in a real window, in both themes                                                                                                |
| `vtt-chat://connect?server=…&code=…` deep link                                                                                                                               | parsed and tested in isolation                                                                                                                                                                                                                                                                                                        | the scheme registered and delivered on Windows, macOS and the Linux AppImage (expected to need the typed code there)                                |
| Protocol 2: a 0.4+ app on another protocol is stopped (`426`); a 0.4 app on a 0.3 server reports `server_too_old`                                                            | `426 update_required` tests; Rust test on a 0.3-style 404                                                                                                                                                                                                                                                                             | a real 0.4 app against a 0.3 server. (Apps up to 0.3.2 never send the header, so a 0.4 server cannot stop them; by design, not a gap to verify)     |

Not built then: the Devices list with revoke on the web (roadmap item 8; built 2026-11-13 with the Account page).

## Built 2026-11-11: visitor sign-up requests (0.4, no version bump)

Design: [SIGN-IN-OPTIONS.md](architecture/SIGN-IN-OPTIONS.md#visitor-sign-up-requests). Setting `signup.requests` (off by default), migration 0026, `SignupService`, `POST /api/signup-requests`, `vtt-admin signup list|approve|reject`, the landing-page form.

- **Built and unit-tested:** store contract (memory and Postgres), service, HTTP (including 404 when off, no enumeration, rate limit), CLI, web API helpers.
- **Not exercised in a browser:** the landing-page form and the first-sign-in notice for an approved account (the notice screen's wording says "has changed"; accurate enough for a new account, not reworded).
- **Not done:** deleting old decided requests (they stay listed; homelab volume).

## Built 2026-11-10 and not yet verified in a real window or on a real server

| Feature                                                                                                                                                                                                                                          | Verified how                                                                                                                                                                               | Still needs                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Status (Online/Away/Offline), tray submenu, status dot, shared with the table                                                                                                                                                                    | state machine, tray menu, rail and server tests                                                                                                                                            | a real tray and window; Away on a real lock                                                                                   |
| Main window opens 480 px wide, full usable height less 50 px each end, centred; remembered placement reset once and when off screen                                                                                                              | 6 unit tests of the size maths (work area, scaling, small and huge screens, off-screen)                                                                                                    | real windows on Windows, macOS, KDE and GNOME (X11 and Wayland), a taskbar on each side, a second monitor, 4K at 200%         |
| Popup windows on Windows (Handouts, Loot, History, Settings, the handout viewer): `panel_open` and `handout_view_open` are async, because creating a webview from a synchronous command deadlocks WebView2 (froze the app on Windows 2026-11-17) | compiles and lints on Linux; the cause matches Tauri's documented known issue (wry#583)                                                                                                    | **Not run on Windows since the fix**: open each popup on Windows and confirm chat still sends                                 |
| Away on Windows (lock desktop) and macOS (`ioreg`)                                                                                                                                                                                               | Windows call compiled in isolation; macOS parser unit-tested                                                                                                                               | a real Windows PC and a Mac                                                                                                   |
| Handouts: notes, picture sets (flip, zoom, reorder, remove, add), PDFs, captions                                                                                                                                                                 | backend tests on memory and real Postgres; panel helpers                                                                                                                                   | the PDF reader and the viewer window in a real app; large images                                                              |
| Loot actions (take, store, return, give) and the shared player list                                                                                                                                                                              | backend tests on memory and Postgres; panel rules                                                                                                                                          | a real window                                                                                                                 |
| Chat in transcripts and search; recording grace period; DM held in place; auto-stop                                                                                                                                                              | backend tests (real timers, real sockets); AI tests; Rust switch rule                                                                                                                      | a real recording through Egress; a DM actually disconnecting                                                                  |
| `RECORD_SOUNDBOARD` effects file                                                                                                                                                                                                                 | capture and recorder tests with a fake LiveKit                                                                                                                                             | Egress                                                                                                                        |
| Retention: raw-audio purge (`RECORDING_RETENTION_DAYS`, `recording purge`)                                                                                                                                                                       | handler, sweep and CLI tests (memory); route test (Postgres)                                                                                                                               | the worker deleting real files on the volume                                                                                  |
| RNNoise noise filter (off, light, standard, strong) with the hum notch                                                                                                                                                                           | measured on real speech (JFK clip) mixed with synthetic fan and key clicks; unit tests                                                                                                     | listening; a real keyboard; the default level                                                                                 |
| Unread dot and desktop notifications                                                                                                                                                                                                             | the policy and icon are unit-tested                                                                                                                                                        | a real pop-up on each OS                                                                                                      |
| `vtt-admin user create`; `backup.sh` / `restore.sh`                                                                                                                                                                                              | CLI tests; the scripts run against a real Postgres and volume (data deleted, restored, compared)                                                                                           | a full restore onto a new machine; `--audio`                                                                                  |
| Phone app (`/app`): chat and whispers, sessions and RSVP, handouts, history                                                                                                                                                                      | 22 web unit tests (socket with a fake WebSocket, chat merge, store, formatting); CSP route test; driven in headless Chromium at 390 px against a real backend and Postgres, light and dark | a real phone and iOS Safari                                                                                                   |
| Phone app: history search, handout viewer (flip, swipe, zoom), install manifest                                                                                                                                                                  | 11 more web unit tests; manifest route test; driven in headless Chromium at 390 px                                                                                                         | a real phone, touch swipe and pinch, iOS Safari, the browser's install prompt                                                 |
| Access matrix: every campaign route refused to the signed-out and to strangers, DM routes to players; a player who leaves is cut off from chat and the voice room                                                                                | `accessMatrix.test.ts` (memory stores), `wsServer.test.ts` (real sockets)                                                                                                                  | the LiveKit `removeParticipant` call against a real server                                                                    |
| D&D Beyond at-a-glance numbers (ability scores, max HP, AC, passive perception)                                                                                                                                                                  | 18 parser tests (fixtures hand-written, plus one modelled on a real sheet); sync test; Postgres round trip                                                                                 | one real sheet (Sorcerer) checked by hand; Barbarian/Monk Unarmored Defense and spell effects such as Mage Armor are untested |
| Release pipeline (`release.yml`, `release-version.sh`, `fetch-release.sh`)                                                                                                                                                                       | version check run by hand (pass and fail); shellcheck; workflow YAML parses                                                                                                                | the workflow itself: no tag has been pushed; Windows and macOS builds; OS code signing                                        |
| Restart recovery: leftover egresses stopped, audio kept, processing queued                                                                                                                                                                       | capture tests with a fake LiveKit; **live drill** against real LiveKit 1.13 + Egress 1.15 (`restart-drill.sh`)                                                                             | a `kill -9` of the packaged backend; recovery across a paused recording                                                       |
| DM deletes a session's audio; disk-low purge with a 3-day warning (`AUDIO_DISK_PURGE`)                                                                                                                                                           | planner and sweep tests; route tests (memory and Postgres); warning notification on real Postgres; panel helpers                                                                           | the button in a real window; the worker's hourly check on a live, filling disk; the warning pop-up on each OS                 |
| Disk use on the status page and `vtt-admin storage`; native `backup-native.sh` / `restore-native.sh`                                                                                                                                             | service and CLI tests; the scripts rehearsed against a real Postgres (data and files destroyed, restored, compared)                                                                        | the threshold on a live disk; the systemd stop and start; a restore on a new machine                                          |
| Notification settings: per-kind switches and quiet hours                                                                                                                                                                                         | the policy (kinds, quiet hours across midnight) is a unit-tested pure function; preference file tests                                                                                      | a real pop-up on each OS                                                                                                      |
| Operator guide and user guide ([docs/guides/](guides/README.md))                                                                                                                                                                                 | written from the code and the existing docs; commands checked against the CLI                                                                                                              | someone other than the author following them on a blank machine                                                               |
| cpal 0.18.2; main window sizing; panel loading screen; mic icons; coloured level meter                                                                                                                                                           | builds, lints, headless tests                                                                                                                                                              | a real window and a headset                                                                                                   |

## Built 2026-11-09 and not yet verified outside tests

Written on a machine with no display, so nothing here has been clicked through in a real window, and none of the external integrations has met a real counterpart.

| Feature                                                                 | Verified how                                                                                                                                                             | Still needs                                                                                                                                                                    |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D&D Beyond sync ([DDB-SYNC.md](architecture/DDB-SYNC.md))               | parser, URL, service and route tests with a fake sheet                                                                                                                   | A real public sheet: the character-service reply shape is from memory, not observed                                                                                            |
| Session history window                                                  | panel helpers tested; Rust path builders tested                                                                                                                          | A real window with a processed recording                                                                                                                                       |
| Status page (`/status`, `/api/status`)                                  | service and route tests; static serving smoke-tested                                                                                                                     | A real Compose/native deployment (LiveKit probe path especially)                                                                                                               |
| Emailed sign-in and reset links (`SMTP_URL`, `PUBLIC_URL`)              | fake mailer; HTML rendered in a browser; pages checked in a browser against a local server                                                                               | The real relay (`notify-relay`) and real mail clients: delivery, sender alignment, banner, dark mode                                                                           |
| Single sign-on ([SIGN-IN-OPTIONS.md](architecture/SIGN-IN-OPTIONS.md))  | fake identity provider (PKCE, nonce, signature, replay, unverified email)                                                                                                | A real Authelia or Keycloak; the in-app "Sign in with single sign-on" button and browser hand-off                                                                              |
| Code sign-in in the app                                                 | Rust compiles; UI type-checked                                                                                                                                           | A real window                                                                                                                                                                  |
| Mixer audio engine (default since 0.5.2; platform path is the fallback) | headless tests (echo -45.8 dB in a simulated room, also with a character voice on), live tests against `livekit-server --dev` using the real sound card of the build box | Used by ear on Linux and Windows (2026-11-17). Not measured: latency, drift, CPU, Bluetooth/USB; the automatic fallback to the platform path when the sound card will not open |
| Four new DM voices (Dragon, God, Drunk, Authoritative)                  | DSP tests on synthetic tones (pitch, layering, wobble, no clipping)                                                                                                      | Listening: levels, echo and wobble amounts are guesses; knobs are constants in `voice_fx/effects.rs`                                                                           |
| Keyboard move-to-group menu                                             | grouping helper tested                                                                                                                                                   | A real window (Radix menu anchoring on a focusable rail item)                                                                                                                  |
| Unused-portrait sweep                                                   | memory-store test and Postgres contract test (real Postgres 0018 migration)                                                                                              | A deployment with real uploads                                                                                                                                                 |
| LiveKit Rust SDK 0.10.1, voice-state snapshot, synchronous room storage | live tests against `livekit-server --dev`                                                                                                                                | Unmute and the voice button in the real window                                                                                                                                 |

## Status by component

Legend: 🟢 built and tested · 🟡 built, only partly verified · ⚪ not started

| Component                                                                                                                                                                                                                                                                                                                                     | State | Verified how                                                                                                                                                                                                                                                                                                                                            | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docs (0.2.0)                                                                                                                                                                                                                                                                                                                                  | 🟢    | read-through                                                                                                                                                                                                                                                                                                                                            | Old design archived in `docs/archive/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Toolchain                                                                                                                                                                                                                                                                                                                                     | 🟢    | CI-equivalent run locally                                                                                                                                                                                                                                                                                                                               | TypeScript 7 in workspaces; root pinned to TS ~6.0 **only** for `typescript-eslint` (see DEVELOPING.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `backend` accounts, sessions, magic links                                                                                                                                                                                                                                                                                                     | 🟢    | 36 unit tests                                                                                                                                                                                                                                                                                                                                           | In-memory store only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `backend` campaigns, invites, characters, DM swap                                                                                                                                                                                                                                                                                             | 🟢    | unit + HTTP tests                                                                                                                                                                                                                                                                                                                                       | Atomic swap tested; Postgres transaction behaviour **UNVERIFIED**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `backend` REST (`/api/auth`, `/api/campaigns`)                                                                                                                                                                                                                                                                                                | 🟢    | 17 HTTP tests over real sockets                                                                                                                                                                                                                                                                                                                         | Rate limiting, safe errors, member-only voice tokens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `backend` WebSocket hub (`/ws`)                                                                                                                                                                                                                                                                                                               | 🟢    | hub tests + real-socket tests + Rust client run once against it                                                                                                                                                                                                                                                                                         | Presence, speaking, DM-only stats, chat, replay/snapshot, revocation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `backend` replay buffer (memory)                                                                                                                                                                                                                                                                                                              | 🟢    | shared contract suite                                                                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `backend` replay buffer (Valkey)                                                                                                                                                                                                                                                                                                              | 🟢    | contract suite against **real Valkey 8** (`iovalkey`), plus a live restart                                                                                                                                                                                                                                                                              | `VALKEY_URL` wired into `index.ts`; a Rust client got `Resumed` (not a snapshot) across a backend restart                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `backend` recording state + consent acks                                                                                                                                                                                                                                                                                                      | 🟡    | unit + hub + real-socket tests; one real Rust↔Node run                                                                                                                                                                                                                                                                                                  | In memory; no durable record, no Egress link                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `backend` Postgres schema + `PostgresStore` + migrations                                                                                                                                                                                                                                                                                      | 🟢    | domain, HTTP and `Store` contract suites on real **Postgres 17**; live restart                                                                                                                                                                                                                                                                          | `DATABASE_URL`; migration applied clean first time; found one bug (malformed ids → 500, fixed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `web/` browser join page + `GET /api/invites/:code` (first run: invite → account → app download)                                                                                                                                                                                                                                              | 🟢    | 4 backend tests (preview shows only the campaign name, bad code = `invite_invalid`, CSP'd page + assets, off when `WEB_DIR` unset); page rendered in headless Chromium; backend image built and contains it                                                                                                                                             | Account creation click-through not automated; `vtt-chat://` scheme not registered by the app yet. See [JOIN-FLOW.md](architecture/JOIN-FLOW.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `backend` durable chat + private whispers (`chat_messages`, `chat.whisper`, `GET /chat`)                                                                                                                                                                                                                                                      | 🟢    | 19 tests on memory **and real Postgres**: a whisper reaches only its two people on every device, never enters the shared replay stream, returns per viewer after a reconnect, is refused identically for self/non-member/unknown; history is viewer-filtered in the store; pruning                                                                      | `rust-sync` now decodes every table frame (`ServerEvent::Table`) and can send whispers and DM commands; the Tauri→panel bridge and UI are not built. See [TABLE-FEATURES.md](architecture/TABLE-FEATURES.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `backend` handouts, maps, images, text snippets (`/api/campaigns/:id/handouts`, media volume)                                                                                                                                                                                                                                                 | 🟢    | 16 HTTP tests on memory **and real Postgres**: drafts invisible to players, show to all / chosen players, byte-sniffed uploads (HTML/SVG/disguised files rejected), size + quota limits, inert download headers, other-campaign ids 404, delete removes the bytes                                                                                       | Verified live in Compose (upload, 404 before show, identical bytes after, HTML rejected); no UI; campaign deletion does not sweep media                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `backend` loot drops with atomic claim (`/api/campaigns/:id/loot`)                                                                                                                                                                                                                                                                            | 🟢    | 7 HTTP tests on memory and **real Postgres**, including four simultaneous claimers over five rounds: exactly one winner every time                                                                                                                                                                                                                      | Whole-item claims only; no UI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `backend` DM soundboard: library (sounds with takes, boards, scenes), DM-only play/stop/scene/volume frames, server-run random layers, late-joiner state                                                                                                                                                                                      | 🟢    | 33 tests: runtime with fake timers/randomness (13), HTTP library API (10), hub frames (10) — DM-only enforced, own-library only, targeted sounds, catch-up on join and replay; library API also on **real Postgres**                                                                                                                                    | The client side (fetch, cache, play) is the tray client; no editor UI; no shipped sound library, fades or hotkeys; state is in memory                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `backend` session schedule, RSVP, reminders, stored notifications and live relay (`/sessions`, `/api/notifications`)                                                                                                                                                                                                                          | 🟢    | 14 tests on memory and **real Postgres**: DM-only scheduling, RSVP tallies, each reminder sent once and never stale, reschedule/cancel, private notifications, relay pushes once, snapshot carries unread; "summary ready" stored by the worker (tested on Postgres)                                                                                    | Reminders and the relay run on timers inside the backend (not exercised in Compose yet); no email nudge; no UI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `backend` party split (voice groups): DM-only frames, `party.state` on join, enforced through LiveKit subscriptions                                                                                                                                                                                                                           | 🟢    | 23 tests (pure model, service against a fake LiveKit incl. diff-only changes and outage, hub frames); **live** against a real LiveKit 1.13.5: the SFU closed the cross-group subscriptions and recreated them on reset                                                                                                                                  | Cooperative isolation, ~2 s for a new track; client side and UI not built; in-memory state; no voice whispers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `backend` Admin CLI (`vtt-admin`: status, settings incl. AI backend, users, one-time codes) + AI settings store                                                                                                                                                                                                                               | 🟢    | 25 CLI tests + store contract on real Postgres; **live** on Postgres+Valkey and inside the Compose container                                                                                                                                                                                                                                            | Backup/restore/reprocess/retention/logs/restart commands are the operations work and not built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `backend` OIDC, SMTP sender (HTML links), chat persistence                                                                                                                                                                                                                                                                                    | 🟢    | Chat persistence 19 tests on real Postgres; OIDC against a fake provider only; SMTP unit-tested                                                                                                                                                                                                                                                         | Real IdP and a real mail server untried                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `rust-livekit` voice client                                                                                                                                                                                                                                                                                                                   | 🟡    | compiles; backoff/resume unit-tested; `audio_probe` on Windows; **joined a real LiveKit room** (2026-11-07, Linux: two identities, backend-minted tokens)                                                                                                                                                                                               | **Audio never heard** (output muted for the test). Release-on-mute measured (~4 ms mute, ~25 ms unmute)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `rust-livekit` auto-rejoin / sleep-wake                                                                                                                                                                                                                                                                                                       | 🟡    | pure parts unit-tested                                                                                                                                                                                                                                                                                                                                  | Supervisor loop needs a live server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `rust-livekit` cue player                                                                                                                                                                                                                                                                                                                     | 🟡    | policy + synthesis unit-tested                                                                                                                                                                                                                                                                                                                          | **Never heard on speakers** (`cargo run -p rust-livekit --example cue_demo`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `rust-sync` WebSocket client                                                                                                                                                                                                                                                                                                                  | 🟢    | 31 tests + run against the real backend                                                                                                                                                                                                                                                                                                                 | Windows only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src-tauri` consent coordinator + `Shell` (cue → gate → ack → indicator)                                                                                                                                                                                                                                                                      | 🟢    | 40 unit tests incl. ordering rules; **live** against a real backend with the real `rust-sync` client (`tauri-client/scripts/consent-live.sh`)                                                                                                                                                                                                           | The gate closes before the cue plays; the ack reaches the server; a fresh client is told "already heard" and plays nothing. Audio of the cue itself not heard on speakers yet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src-tauri` shell: tray icon, mic gate, account sign-in (Rust HTTP), saved session + silent resume, panel windows, panel event feed, recording, handouts, loot, schedule, soundboard and voice-group panels, local soundboard playback (`rust-livekit::sound`), `recording_control`, allow-listed REST relay (`campaign_api`/`campaign_file`) | 🟡    | 51 Rust tests (account normalisation/keychain-vs-file persistence/migration/no-token status, bridge tail bounded, panel allow-list); account client **live** against a real backend (login, campaigns, voice token, bad password, logout); the **real app launched**, resumed a saved session with no window and the backend saw the player come online | the relay/recording client is tested against an in-process HTTP server, not the real backend; the soundboard engine opened the real output device in a test (nobody listened, and a real clip from the server was never played end to end); the new panels were not run against a live backend and the panel UI was not seen in Tauri; panel windows were not opened/eyeballed (no tray click automated); no autostart/updater yet; session token is in the OS keychain (Credential Manager / Keychain / Secret Service via `keyring`) with a 0600-file fallback when none exists — the real keychain path was not exercised by a test, only an in-memory store; `vtt-chat://` scheme not registered |
| `panels-ui`: account (sign-in only), roster + mute, chat with whispers                                                                                                                                                                                                                                                                        | 🟡    | 16 unit tests (event model: snapshot, presence/audio, whisper merge/dedupe, unknown ignored); typecheck, lint, build clean                                                                                                                                                                                                                              | Not yet viewed inside the Tauri window; no handouts/loot/soundboard/party/schedule panels, no DM recording control yet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `panels-ui` main window: avatar rail (speaking glow, hover card), themed chat (whispers, slash commands, loot/handout cards), top bar (REC timer, voice toggle, groups), bottom bar (mute, meter, composer), DM effects drawer, Settings / Handouts / Party-inventory windows, five themes                                                    | 🟡    | 75 unit tests (themes incl. WCAG contrast for every theme and variant, commands, rail, timeline, cards, recording timer, voice action); typecheck, lint, build clean; the tray icon states were rendered and viewed                                                                                                                                     | **Seen only briefly in a real window** (an early skeleton). The full UI has not been eyeballed against a live backend. The level meter is 0/full from the speaking flag (LiveKit's `audio_level()` is server-reported). No Settings Audio tab, no coin split / `claimed_for`, no DM voice effect, no drag-to-group                                                                                                                                                                                                                                                                                                                                                                                   |
| `ai` pipeline library                                                                                                                                                                                                                                                                                                                         | 🟢    | 24 tests with fakes                                                                                                                                                                                                                                                                                                                                     | Whisper JSON, merge (drops private tracks), chunking, map-reduce summaries, Ollama client                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ai` speech-window segmentation (`speechWindows.ts`, `ffmpeg.ts`, `whisperCli.ts`)                                                                                                                                                                                                                                                            | 🟢    | 21 unit tests; run on a real 10-minute track on CPU and GPU: correct text, offsets within the 0.4 s pad                                                                                                                                                                                                                                                 | Not wired into a job queue yet (the records work). The -40 dB threshold is tuned on a synthetic track only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ai` providers: OpenAI-compatible Whisper + LLM, failover (`lib/providers/`)                                                                                                                                                                                                                                                                  | 🟢    | 27 unit tests; **live**: against a real whisper.cpp server (`--inference-path /v1/audio/transcriptions`) and Ollama `/v1/chat/completions`; a dead remote fell back to local CPU end to end                                                                                                                                                             | Not yet checked against the gaming PC, a cloud API, or faster-whisper-server. Fallback timeout/interval not yet an operator setting (CLI flags only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ai` `buildJobProviders` (settings → providers for one job)                                                                                                                                                                                                                                                                                   | 🟢    | 5 unit tests with fakes                                                                                                                                                                                                                                                                                                                                 | Not called by a job runner yet (the records work)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ai` records store + job queue + worker (`lib/records`, `lib/jobs`, `cli/worker.ts`)                                                                                                                                                                                                                                                          | 🟢    | memory and **real Postgres** suites (privacy trigger, atomic transcripts, `SKIP LOCKED` claims, lease expiry); **live** in Compose end to end                                                                                                                                                                                                           | Retryable with backoff; a track already transcribed is not redone; private tracks excluded in code, in the store query, and by a DB trigger                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Recording capture: DM start/pause/resume/stop → Egress per-speaker files → `recordings`/`recording_tracks` rows → processing job (`RecordingCapture`)                                                                                                                                                                                         | 🟢    | 12 unit tests with a fake LiveKit; **live** in Compose: real LiveKit + Egress + Rust sync clients acknowledging + worker, no manual step; bookmarks (started/stopped) stored                                                                                                                                                                            | A player is recorded only after acknowledging the cue; pause = stop, resume = new files (a speaker gets several tracks, each with its own offset). Restart mid-recording marks it `failed` (files stay on disk). Offsets assume the backend and LiveKit clocks agree. Private/whisper routing not built (the table features)                                                                                                                                                                                                                                                                                                                                                                         |
| Records API (`/api/campaigns/:id/recordings`: list, detail, transcript, full-text search, DM delete)                                                                                                                                                                                                                                          | 🟢    | 15 HTTP tests on memory **and real Postgres** (full-text search, cascade delete): membership required, DM-only summaries reach the DM alone in list/detail/search, other-campaign ids are 404, private tracks never appear                                                                                                                              | No history panel yet (the API has no UI); "DM confirms → delete raw audio" is not built (the backend does not mount the recordings volume); search uses English stemming only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ai` `records-smoke` runner + `infra/records-smoke`                                                                                                                                                                                                                                                                                           | 🟡    | **run 2026-11-07** on real recorded tracks (Egress → ffmpeg → whisper.cpp → Ollama)                                                                                                                                                                                                                                                                     | Chain works; timestamps need our own silence segmentation (AUDIO-SPIKE-RESULTS Finding 4); a repeated sample, not a real session                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `livekit/*.dev.yaml`                                                                                                                                                                                                                                                                                                                          | 🟡    | server config exercised via the Compose bundle                                                                                                                                                                                                                                                                                                          | Egress config unverified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `infra/compose/` Docker Compose bundle (Caddy, backend, Postgres, Valkey, LiveKit)                                                                                                                                                                                                                                                            | 🟡    | brought up on the dev PC: health, auth/campaign flow, LiveKit join                                                                                                                                                                                                                                                                                      | See [infra/compose/README.md](../infra/compose/README.md); no Egress/AI yet; no fresh-VM or public-domain run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `infra/install.sh` native installer (Ubuntu 24.04)                                                                                                                                                                                                                                                                                            | 🟢    | run end to end in a throwaway systemd Ubuntu 24.04 container: packages, Node, LiveKit (checksum-verified), secrets, DB, build, units; `vtt-admin status` all green; re-run keeps secrets and data; `--with-records --skip-ollama` also built whisper.cpp from source, and the whisper server and worker came up                                         | Ollama install path not run (1.5 GB download; `--skip-ollama` covers a remote LLM); needs a repo checkout; no `curl \| bash` form; Egress not installed natively; not yet run on a real VM, with a public domain, or on arm64                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `web` (mobile SPA), `status` page, `ddb` import                                                                                                                                                                                                                                                                                               | ⚪    |                                                                                                                                                                                                                                                                                                                                                         | the 0.3 to 0.4 work, 8, 10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## What has run against the real thing (not a fake)

1. The Rust sync client ↔ the real Node backend, twice: connect → auth → snapshot → audio state → chat; and the full recording-consent loop (start while connected → ack → fresh reconnect told "already acknowledged").
2. `audio_probe` on Windows 11: device enumeration, which AEC/NS/AGC are active, release/re-acquire timing. (OS mic indicator **not** eyeballed.)

Everything else is unit/integration-tested against fakes or in-memory stand-ins.

## Needs the DEV box (do these first when back) — historic, 2026-11-07

_Kept as a record. Most of it has since been done or superseded; the live list of what is unproven is the [stocktake](#stocktake-2026-11-21-what-is-built-and-what-is-not-yet-proven) and [quality validation (0.6)](tracker/0.6-QUALITY-VALIDATION.md)._

_Update 2026-11-07: the dev PC is back. Items 1–2 are done and a first LiveKit join has run; the rest are still open._

In dependency order:

1. ~~Postgres~~ **done 2026-11-07** (dev PC, Docker): adapter written, migration applied, suites pass on both stores.
2. ~~Valkey~~ **done 2026-11-07**: contract suite passes on real Valkey; `VALKEY_URL` wired. Still to check: that LiveKit server + Egress run on Valkey, and which Ubuntu LTS packages it.
3. **Two-machine voice test** with open mics and speakers on a real LiveKit server (use `livekit/livekit.dev.yaml`): echo, noise, CPU, latency, per-OS active AEC. Watch the OS mic indicator during `audio_probe -- 5 3000`. Then decide the playout trade-off below.
4. **Rejoin tests:** drop the network, sleep/wake the laptop mid-call; token refresh through the connect-info provider.
5. **Listen to the cues** (`cue_demo`) and judge them.
6. **Part B on a Linux server:** LiveKit + Egress + Redis/Valkey + ffmpeg + whisper.cpp + Ollama; follow [infra/records-smoke/](../infra/records-smoke/README.md). Record real-time factors for `small`/`medium` on CPU (and GPU if any) in `RECORDING-AND-SUMMARIES.md` and `DEPLOYMENT-AND-TRANSPORT.md`. The Egress config may need correcting.
7. Linux/macOS builds of `rust-livekit` and `rust-sync` (best-effort per Andy).
8. CI: push and see the workflow actually run; it has not since 0.2.0.

## Assumptions made without Andy's confirmation

Each is one constant or setting; change freely.

| Assumption                                                                                                                                                                                 | Where                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| Playback uses WebRTC's audio layer as-is (**no per-player gain, no soundboard mixer yet**); revisit with our own mixer only if acoustic tests demand it                                    | `AUDIO-SPIKE-RESULTS.md`                |
| Recording-start acknowledgement expires after **30 min**                                                                                                                                   | `backend/src/lib/recording/ackStore.ts` |
| Invite expiry **7 days**; magic link **15 min**; min password **10**; scrypt N=2^15                                                                                                        | `backend/src/consts/index.ts`           |
| Rate limits: 10 logins/15 min per IP+email; 10 chat msgs/10 s; 20 invite tries/15 min                                                                                                      | `backend/src/lib/app.ts`, `hub.ts`      |
| Replay buffer 500 events / 10 min; stats every 5 s in a voice session; idle = online/offline only                                                                                          | `SYNC-PROTOCOL.md`                      |
| Whisper/LLM defaults: CPU `small.en` q5_1 (Andy, 2026-11-16) + qwen3.5:4b (confirmed by Andy 2026-11-17), GPU `large-v3-turbo` + qwen3:8b (measured 2026-11-12, not yet confirmed by Andy) | `compose.yml`, `compose.gpu.yml`        |
| Panel-toggle hotkey is **Ctrl+Shift+P** (was Ctrl+Shift+O)                                                                                                                                 | `src-tauri/src/hotkeys.rs`              |
| Cues are synthesised tones; **a spoken "Session recording in progress" clip is not built** and needs an asset decision                                                                     | `rust-livekit/src/cue/`                 |
| The Admin CLI talks to the database directly (no HTTP, no sign-in); AI API keys live in the environment, never the database                                                                | `backend/README.md`                     |
| AI fallback: switch to local after **600 s** unreachable, retry every **30 s**; local is always configured                                                                                 | `shared/src/lib/aiSettings.ts`          |

## Open decisions

- Purge-rule defaults for stale raw audio (next session / age / free storage) and whether the DM is warned first
- Mobile SPA scope · optional container bundle · server sizing (answered by the spike) · cloud-adapter seams
- Retire the two old Memory Hub records (`vtt-chat-app-architecture-and-decisions`, `vtt-chat-app-state-resilience-and-overlay-gotchas`) — waiting on Andy's review

## Next buildable without the DEV box

- Wire `rust-sync` + the consent coordinator into `src-tauri` (the tray client): start/stop on sign-in, execute coordinator commands, gate the mic in `hotkeys::apply_microphone_mute`, forward events to panels
- Report connection stats (RTT/jitter/loss) from `rust-livekit` to feed the DM status screen
- Real panels in `panels-ui` (roster, mute/PTT, recording indicator, DM recording control, connection-status screen)
- Durable recording records (start/stop/pause timestamps as session bookmarks) ahead of the records work

## Bugs found by tests so far (and fixed)

| Found by                                      | Bug                                                                                                                                                                                     |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP test                                     | Oversize request bodies returned 500; now 413                                                                                                                                           |
| Protocol test                                 | A frame type like `constructor` resolved to an inherited property and could crash the parser; now `Object.hasOwn`                                                                       |
| Design review while writing the Valkey buffer | Sequence numbers were not scoped to a stream, so after a restart a client could be told it was caught up with a _different_ stream; streams now carry an epoch (TS hub and Rust client) |
| Probe                                         | `start_recording` fails until a recording device is selected explicitly                                                                                                                 |

## Commits this session

`5341995` docs rewrite · `1a5d593` v0.2.0 + TS7/Vite8/Vitest5 · `2c64227` the legacy teardown (0.2.0) · `23655e4` the audio spike groundwork · `a1fbe3f` cue player · `e29e8a7` identity/campaign domain · `01bba47` REST + Valkey decision · `bd3c70d` WebSocket hub · `c52f610` rust-sync · `8869813` stream epoch + Valkey buffer · `9ef6992` recording-consent loop

## Tauri version

On Tauri 2.12.5 (plugins: window-state 2.5, global-shortcut 2.4; `@tauri-apps/api` ^2.12). **Tauri 3 is alpha only** (`3.0.0-alpha.x` on crates.io and npm `next`), so we stay on 2.x until it has a stable release. The earlier "rustc ICE in json-patch" that blocked 2.12 was a corrupt `target/` cache, not the toolchain; a full `cargo clean` fixed it. If `rustc unexpectedly panicked` appears after a dependency bump, clean before concluding anything.

## The tray client additions (2026-11-08)

- **Idle cost, measured:** the debug build hidden in the tray (no window open) used **0.07% CPU over 30 s** and ~94 MB RSS. The release build and a 4-hour run are not measured — `tauri-client/scripts/soak.sh` records CPU/RSS per minute for that.
- **Crash recovery:** `src-tauri/src/supervisor.rs`. Release builds (or `VTT_SUPERVISE=1`) run a supervisor that restarts the app after an abnormal exit; verified live by SIGKILLing the child (restarted in 1 s). `VTT_NO_SUPERVISE=1` opts out. A clean exit (tray Quit) ends both. Not verified: a real native crash (SIGSEGV from the shell was swallowed by the process's own handlers), or the Quit path through the tray.
- **Links and autostart:** `vtt-chat://connect?server=…` registers on Linux at start (`~/.local/share/applications/vtt-chat-app-handler.desktop`); firing one at the running app kept a single instance. Installed builds on Windows/macOS register the scheme through the bundle (no installer is built yet). Autostart is a Settings toggle, off by default; verified only by compiling and the plugin's own behaviour, not by logging out and in.
- **Hardened:** server addresses are now validated as `host[:port]` (`javascript:alert(1)` used to be accepted as a host).
- **Connection screen:** `LinkProbe` reads WebRTC's remote-inbound report (RTT, jitter, loss); unit-tested on constructed stats, **not yet seen against a real LiveKit server** (none is installed on the dev box).
- **Open decision — auto-update:** needs (1) a signing key pair (the private key must be kept secret and backed up) and (2) somewhere that serves `latest.json` plus the installers. For a self-hosted project the natural place is the operator's own backend (`CLIENT_URL_*`), but then the _server_ decides which client binary players run. Not built until chosen.

## Test table, updates and character voice (2026-11-08, later)

- **A running test table.** `livekit-server --dev` (v1.13.11, installed in `~/.local/bin`), the backend on Postgres + Valkey, `npm run dev:seed` (a DM account, four players with characters, loot, a handout, a session) and `npm run dev:mock` (the four players join voice as real LiveKit participants publishing synthetic speech, chat, whisper the DM and report link stats). Checked from the DM's side over the WebSocket: all four online and in voice, stats and chat arriving. See DEVELOPING.md. Not exercised: Egress/recording (no Egress server here).
- **Client updates:** built and unit-tested end to end on the server side and in the client (`docs/architecture/CLIENT-UPDATES.md`). A signing key pair exists at `~/.tauri/` (private key without a password: **back it up and add a password before real releases**). A real signed AppImage build was attempted; see the section below for what happened.
- **DM character voice:** five voices, DSP unit-tested on synthetic tones, own-capture path starts and releases the real microphone on this machine. **Not listened to**, latency and CPU on a live call unmeasured (`docs/architecture/DM-VOICE-EFFECT.md`, "As built").

## The one-command install (2026-11-14)

`infra/get.sh` (see [the operator guide](guides/OPERATOR-GUIDE.md#install-with-docker-compose-recommended)) installs a server on a blank
Ubuntu or Debian machine: questions (domain, email), Docker from Docker's apt repository, the release's Compose bundle in
`/opt/vtt-chat`, `setup.sh`, pull and start, `ufw` rules if active, the first Admin and a sign-in code, and next steps; re-running
updates within the installed minor line. **Verified:** the helpers (`infra/get.test.sh`, in CI), a dry run, and a full run on the dev
workstation (Docker present, `localhost`, published `0.4.0-dev.6` images: pull, healthy stack, Admin and code, an update re-run
keeping accounts). **Not verified:** the Docker install and `ufw` steps on a blank machine, a Let's Encrypt certificate, `--with-records`
through the installer. **Found while testing:** `vtt-chat.prosser.online` resolves to Cloudflare's proxy addresses; it must be
"DNS only" for voice, and the installer now says so.

## The first real-VM deploy (2026-11-14)

`vtt-chat.prosser.online` on a Proxmox VM (4 vCPU, then 16 GB, Ubuntu Server 26.04, a 2010 Xeon with no AVX) behind a home line and a
Cloudflare Tunnel, installed with `infra/get.sh` from the published 0.4.x images. **Verified:** the one-line install and an update re-run;
the stack healthy; **HTTPS with a real certificate through Cloudflare's DNS challenge** (the tunnel points at `https://<vm>:443`, nothing skips
verification); ufw installed, enabled and correct (SSH first); the first Admin signed in, set a password and uploaded an avatar; the update
feed offering the release to the app. **Found and fixed on the way (0.4.1 to 0.4.2):** the web strip broke the image build; the installer
needed to cope with a minimal Ubuntu, busy ports and a CPU without AVX (Whisper died with an illegal instruction: a compat build runs but
at 5.5 times the audio's length, so the gaming PC is the real answer); a home line needs the tunnel and the DNS challenge; `vtt-admin` needed
`sudo` when `.env` was unreadable. **Verified since (2026-11-15):** the desktop app (Linux) signed in to that server and recorded a few minutes of real voice, which the
CPU Whisper and Ollama on the VM turned into a transcript and summaries ("not fast, but it works"); the web chat on an iPhone works
(its on-screen keyboard took too much room and offered a Passwords bar on the note, schedule and loot forms: fixed in 0.4.5 and
checked only in an emulated touch browser). The desktop's top bar, status pill, Settings and history were reworked from that
hands-on use (0.4.3 to 0.4.5). **Not yet verified:** voice between two real clients over the internet (ports are forwarded), the 0.4.5
iPhone keyboard fix on the phone itself, and a second person doing the install.
