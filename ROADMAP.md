# Roadmap

**Purpose:** The plan for VTT Chat App, derived from [.claude/CLAUDE.md](.claude/CLAUDE.md): what was delivered, in order, and what is next. **This file is a summary on purpose.** The design, the decisions and who made them, and the build record for every closed stage are in the [build tracker](docs/tracker/README.md); what has really run, as opposed to what is built, is in [BUILD-STATUS.md](docs/BUILD-STATUS.md). Detailed task breakdowns are written per stage when it starts.

**Status legend:** 🟢 Done · 🟡 In Progress · ⚪ Not Started · ⚫ Superseded

**Sequencing rule:** prove the riskiest cross-cutting unknowns first, before investing in feature breadth. State discipline ([Stage 0.5](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#state-and-resilience-rules)) is locked in before any stateful UI is built.

**Principles every stage inherits** (from [CLAUDE.md §2](.claude/CLAUDE.md)): self-host first with zero cloud reliance; cloud is an optional advanced adapter; the server is the source of truth; consent is visible; quiet when idle.

---

## Where we are (2026-12-04)

**Stages 0 to 15 are built and closed:** a problem found in any of them is a bug, fixed in a patch. The latest release is **0.8.1** (2026-12-08, protocol 6): nobody left connected after the game, and Recall opens its source. 0.8.0 brought Recall and the new contract (campaign memory in the glossary, lore storage). **Stage 16** continues with 0.8.2 (memory grows), 0.8.3 (the memory stress test and its fixes) and 0.8.4 (lore import). What each release changed is in [CHANGELOG.md](CHANGELOG.md); what has really run is in [BUILD-STATUS.md](docs/BUILD-STATUS.md); the long notes of finished work are in [the tracker](docs/tracker/README.md).

| Stage                          | State | What was delivered                                                                                                                                                                                                                                                                                                                       | Detail                                                                                                                            |
| ------------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 0 Foundations                  | 🟢    | Monorepo (npm and Cargo workspaces), lint, format, CI and conventions.                                                                                                                                                                                                                                                                   | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#foundations)                                                        |
| 0.5 State and resilience       | 🟢    | The rules for client state on long sessions (leaf isolation, no-op guards, hidden is the default).                                                                                                                                                                                                                                       | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#state-and-resilience-rules)                                         |
| 1 Pivot cleanup                | 🟢    | The old browser-overlay design removed and the repo rewritten (v0.2.0).                                                                                                                                                                                                                                                                  | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#0.2.0-foundations-in-place)                                         |
| 2 Audio and records spike      | 🟢    | The Rust audio and LiveKit client, echo cancellation, the cue player and Egress recording, measured on real machines.                                                                                                                                                                                                                    | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#audio-and-records-spike)                                            |
| 3 Server core                  | 🟢    | Accounts, campaigns, invites, DM swap, the REST and WebSocket layer with replay, Postgres and Valkey, recording consent and the Admin CLI, in both install tiers.                                                                                                                                                                        | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#server-core)                                                        |
| 3b Deployment buildout         | 🟢    | Published images, the one-command installer, the protocol handshake, server-chosen client builds, web onboarding and Devices.                                                                                                                                                                                                            | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#deployment-buildout-added-2026-11-11)                               |
| 4 Tray client                  | 🟢    | The system-tray app: main window, voice and mixer, status, notifications, auto-rejoin, autostart and the updater.                                                                                                                                                                                                                        | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#tray-client)                                                        |
| 5 Records and AI summaries     | 🟢    | Per-speaker recording, Whisper, and a scribe then a bard, on the operator's own hardware (or a remote one, with fallback); search; DM-only summaries.                                                                                                                                                                                    | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#records-and-ai-summaries-core)                                      |
| 6 Table features               | 🟢    | Chat and whispers, handouts, loot, party splits, the soundboard, schedule and RSVP. Voice whispers were dropped.                                                                                                                                                                                                                         | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#table-features)                                                     |
| 7 Web app                      | 🟢    | The same app on any device at `/app`, with chat commands, history and handouts.                                                                                                                                                                                                                                                          | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#mobile-web-app)                                                     |
| 8 Operations                   | 🟢    | `vtt-admin`, the public status page, backup and restore.                                                                                                                                                                                                                                                                                 | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#operations-admin-cli-and-status-page)                               |
| 9 Hardening                    | 🟢    | The idle-CPU cause found and fixed, container hardening, records a CPU-only server can keep up with, updates that clean up after themselves.                                                                                                                                                                                             | [detail](docs/tracker/0.5-HARDENING.md#cross-platform-hardening-and-production-readiness)                                         |
| 10 Integrations and loot       | 🟢    | D&D Beyond sync, single sign-on, the release pipeline, loot management and chat history. The rest of its list is ideas.                                                                                                                                                                                                                  | [detail](docs/tracker/0.5-INTEGRATIONS-AND-LOOT.md#optional-integrations-advanced-users)                                          |
| 11 Protocol 4 and verification | 🟢    | 0.6.0 (protocol 4): loot re-drop and confirm, the soundboard, DM Notes, the glossary, the storyteller setting, the off-site notice, sheet details. 0.6.1: the sound deck, the phone table page, macOS Intel.                                                                                                                             | [detail](docs/tracker/0.6.0-PROTOCOL-4.md#protocol-4-and-verification-060-and-061-planned-2026-11-18)                             |
| 12 Storytelling                | 🟢    | The Claude and OpenAI connectors, a glossary into Whisper and corrections, a structured scribe, the Chronicler, campaign memory and five storytellers. **Unit-tested only; none has met a real session.**                                                                                                                                | [detail](docs/tracker/0.6.2-STORYTELLING.md#storytelling-roles-personas-and-campaign-memory-idea-2026-11-17-scheduled-2026-11-18) |
| 13 Quality validation          | 🟢    | Closed 2026-11-24 (Andy). The demo campaign run end to end on real hardware, the manual sweep accepted, chunking built; problems from here are bugs.                                                                                                                                                                                     | [detail](docs/tracker/0.6-QUALITY-VALIDATION.md)                                                                                  |
| 14 Polish on protocol 4        | 🟢    | 0.6.3 to 0.6.7, no wire change: a font for every language, one icon set, language spans, History tabs, the voice tone presets, the table's new layout and the soundboard window.                                                                                                                                                         | [detail](docs/tracker/0.6.3-TO-0.7.1-ROADMAP-DETAIL.md)                                                                           |
| 15 Protocol 5 (0.7.x)          | 🟢    | Closed 2026-12-04 (Andy). 0.7.0 the wire contract, Postgres 18 and Valkey 9.1; 0.7.1 handouts, history and table cards; 0.7.2 the DM's hand: `/npc`, the aside, ask to mute, other-table activity, the weekly email, help guides.                                                                                                        | [detail](docs/tracker/0.7-PROTOCOL-5.md)                                                                                          |
| 16 Campaign memory (0.8.x)     | 🟡    | **0.8.0 released (2026-12-06):** Recall and the protocol 6 contract. **0.8.1 released (2026-12-08):** Recall opens its source, nobody left connected. **Next:** 0.8.2 memory grows (a graph that keeps AI cost flat), 0.8.3 the memory stress test and its fixes, 0.8.4 lore import, later 0.8.x the memory map and Wayland global keys. | [below](#stage-16-campaign-memory-protocol-6-080)                                                                                 |
| 17 to 19                       | ⚪    | Ideas, not scheduled: Linux package repositories; a pinned self-signed certificate; several workers.                                                                                                                                                                                                                                     | [below](#stages-17-to-19-ideas-not-scheduled)                                                                                     |
| Future ideas                   | ⚪    | Parked, undesigned.                                                                                                                                                                                                                                                                                                                      | [below](#future-ideas)                                                                                                            |

```mermaid
flowchart LR
  A["Stages 0 to 15<br/>built and closed"] --> M["Stage 16<br/>campaign memory<br/>protocol 6 (0.8.0)"]
  M -.-> D["Stages 17 to 19<br/>and future ideas"]
```

---

## Stage 16: campaign memory, protocol 6 (0.8.0)

**Status:** 🟡 **0.8.0 released (2026-12-06)**: Recall and the contract; **0.8.1** (2026-12-08). 0.8.2, 0.8.3 (stress test), 0.8.4 (lore import) and later releases (the memory map, Wayland keys) follow (the plan is the table below). **Design: [campaign memory and Recall](docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md)**, which replaces Andy's draft specs ([CAMPAIGN-GRAPH-MEMORY.md](docs/architecture/CAMPAIGN-GRAPH-MEMORY.md), kept as source material). Order followed: the throwaway [Recall spike](docs/tracker/plans/2026-12-04-0.8.0-recall-spike-plan.md) on the dev VM, then the protocol 6 wire inventory is frozen from its results, then the build. The cost, accepted: a second whole-stack update (0.7 to 0.8).

### Release plan, 0.8.x

All are PATCH releases on protocol 6: 0.8.0 already serves the fields they fill, so a 0.8.x app and server mix.

**Focus (Andy, 2026-12-09):** 0.8.2 is released first. Nothing below it starts until it is out, and the 0.8.x work stays about memory that grows and feeds the AI. The rows after 0.8.4 are captured so they are not lost, not committed to.
Status: 🟢 done, 🟡 partly, ⚪ not started.

| Release                | State | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0.8.0** (2026-12-06) | 🟢    | **Recall and the contract.** Passage index (pgvector + full-text, hybrid, indexed live and backfilled on first start), the DM's Recall panel (tray and `Ctrl+Shift+R`; words first with highlights and Markdown, then at most five "Might be related" by meaning), operator settings (on/off, local, remote or cloud indexing), the pgvector database image, memory and the glossary as one list (fields served, DM-only entries never reach a tale), campaign export v2, lore import storage and routes (nothing processes them yet), the voice headcount that lets indexing wait. Dev builds `dev.1` to `dev.3` ran on the dev VM, with indexing on the gaming PC. |
| **0.8.1** (2026-12-08) | 🟢    | **Nobody left connected after the game** ([design](docs/tracker/specs/2026-12-08-0.8.1-end-of-session-design.md)): walk-away timers, "Session over" with Hang Up and End Session, forgotten recordings paused and stopped, a DM Recording menu in the tray. **Recall opens its source** (a handout or DM Notes PDF at its page, a DM Notes heading, a transcript at its time), a Recall button on the Campaign screen, and a [hardware guide](docs/guides/HARDWARE.md). Wire additions are optional: `mediaId` and `page`, and the `table.*` / `recording.auto` messages.                                                                                            |
| **0.8.2**              | ⚪    | **Memory grows.** One search behind Recall and History, and optional server-side usage counters for the operator ([phased plan](docs/tracker/plans/2026-12-09-0.8.2-memory-grows-phases.md)); the memory call writes relations and threads; recall marks are promoted into memory; an entry's visibility follows its evidence; the small ranked package replaces `relevantMemory` in every AI call; glossary suggestions filled from memory; the glossary screen shows gist, kind, relations and pending gists; `/npc` picks from the people met; progress-watching for local LLM calls. No wire change.                                                             |
| **0.8.3**              | ⚪    | **The memory stress test, and the fixes it finds** (Andy, 2026-12-09). Eight staged, text-only sessions with planted errors, loaded one at a time into the real memory pipeline with Andy as DM, scored against an answer key; what it shows is fixed in this release. Nothing starts before 0.8.2 is out. No wire change. [Design](docs/tracker/specs/2026-12-09-memory-stress-campaign-design.md), [plan](docs/tracker/plans/2026-12-09-memory-stress-campaign.md).                                                                                                                                                                                                |
| **0.8.4**              | ⚪    | **Lore import.** Text and structured-notes import, audio upload, the desktop narration recorder and the preview-and-tick screen. (moved from 0.8.3 on 2026-12-09.) No wire change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Later 0.8.x**        | ⚪    | **A read-only map of campaign memory** (Andy, 2026-12-09): the people, places and items as dots, relations as threads, click to centre, zoom from region to city to district. Reads what the glossary route already serves, so no wire change. [Idea and decisions](docs/tracker/specs/2026-12-09-memory-map-idea.md). Also **global shortcuts on Wayland** (Andy, 2026-12-06): through the Global Shortcuts portal, so Recall's `Ctrl+Shift+R`, mute and the panel key work there. Not designed: the portal lets the desktop, not the app, pick the key (see Future ideas, customisable hotkeys).                                                                   |
| **0.9.x**              | ⚪    | **Wire changes for memory** (Andy, 2026-12-09). In this order: **merge** (drag one entry onto another, with undo, the AI offering merges as suggestions, and a DM-only "is secretly" link for disguises); **flag and status** (DM-only highlight, one multi-select status field as a filter); **a limited, read-only map for players**, once privacy is proven on more data. A minor bump: new routes and fields, `PROTOCOL_VERSION` with it. Same idea doc.                                                                                                                                                                                                         |
| **Unscheduled**        | ⚪    | Tuning Recall once more campaigns' data is in (Andy: "a good start", the "Might be related" cap is a guess); Recall in the phone web app; the white-square flash at a window's corner on some Wayland desktops (looks like a compositor glitch, unconfirmed; seen again 2026-12-09 in 0.8.2-dev.3 as a black square that stays, and Andy suspects it appears when voice connects).                                                                                                                                                                                                                                                                                   |

Design and the frozen wire rows: [the wire inventory](docs/tracker/specs/2026-12-04-protocol-6-wire-inventory.md).

**Why (Andy):** turn lots of disconnected, badly remembered sessions into a living world, and give the DM the power to remember the smallest detail. The moment it is for: the players decide to visit the random trader from three sessions ago, and nobody remembers his name.

```mermaid
flowchart LR
  S["Transcripts · scribe notes · DM Notes<br/>handouts + PDFs · lore · table chat"] -->|cut + embed| P[("passages<br/>pgvector + full-text")]
  S -->|after each session, LLM| M[("memory entries<br/>= the glossary")]
  M --- R["one-line relations<br/>open / resolved threads"]
  DM((DM)) -->|Recall| P
  DM -->|Recall| M
  DM -.->|opens a result| M
  M -->|small ranked package| AI["scribe · bard · Chronicler"]
```

- **Two key rules (Andy, 2026-12-05): it never adds to the DM's workload, and it never affects active sessions.** The AI acts when it is confident and asks only when unsure, always passively (a quiet marker in the glossary, never a notification or anything during play); the DM's own words are never changed; heavy indexing on the server's CPU waits while anyone is in voice.
- 🟢 **Recall, the headline.** The DM opens a small panel from the tray or a hotkey, types a description, and sees results as they type: the matching people, places and things as cards, then the actual moments, quoted with the session and time, note, handout or chat they came from. **Search only, no AI-written answer**, so it is instant on a CPU-only server with no GPU or cloud. **DM only** in 0.8.0, in the desktop app. Hybrid search: `nomic-embed-text` embeddings in **pgvector** find "trader" when the transcript says "peddler", and the existing full-text search keeps exact names exact, merged by rank. Known limit, accepted: mid-session it finds everything up to last session plus tonight's chat and DM Notes, not tonight's spoken words.
- 🟢 **What it searches:** transcripts (so details the scribe dropped are still found), scribe notes, the DM-only summary, DM Notes and their PDFs, handouts and their PDFs (pictures by title and tags), imported lore and table chat. **Whispers and private audio are never indexed**, with the same database guard as transcripts.
- 🟡 **Recalling a fact makes it memory.** (0.8.0 records the marks; 0.8.2 promotes them.) A result the DM opens is marked, and the next processing job promotes it into campaign memory (a session recalled mid-recording links the old moment to tonight). The DM's attention decides what matters, with no review queue and no homework.
- 🟡 **Campaign memory, grown (not replaced).** (0.8.0 serves the fields and one list; 0.8.2 fills them.) Today's memory entries and the glossary become one list (the people, places, groups, items, quests and story **threads**), each with a one-line gist, one-line relations to other entries, and evidence pointing back at passages. The DM's own entries are never overwritten. Every AI call gets a **small ranked package** (recent, frequent, recalled, mentioned tonight, open threads) instead of a growing pile, so session 200 costs about what session 20 does. Trimmed from the draft spec on purpose: no relationship scores, thread lifecycles, authority levels or conflict queue.
- 🟢 **Who sees what.** Every passage and entry carries its visibility. An entry built only from DM-only sources stays DM-only, so a DM Notes secret never reaches a tale.
- 🟢 **The operator decides.** Recall can be switched off, and its embeddings run locally (the default, ~0.5 GB of memory when loaded), on a remote machine the operator controls, or with a cloud provider (opt-in, with the off-site notice). A remote falls back to local only with the same model; changing the model re-embeds everything in the background.
- 🟢 **Deployment.** Our own `postgres:18-alpine` image with pgvector compiled in (staying on Alpine keeps existing volumes' text collation, so the upgrade is an image swap); the native install adds the pgvector package. Upgrading indexes existing campaigns once, with embeddings only and no AI reprocessing.
- 🟡 **Memory in the glossary, and the lore pipeline (Step H).** (0.8.0 stores imports; 0.8.4 processes them.) "Import lore" is an AI pipeline, not an upload: structured notes (read with no AI call), unstructured text, or an audio narration the DM records. It extracts entries and relations and reconciles with what memory holds: confident entries are saved at once, and only the unsure ones wait, passively, for the DM to tick. Imported entries are DM-only by default, also become searchable passages, and the narration audio is deleted once transcribed.
- ⚪ **Glossary suggestions filled from memory**, so Whisper learns the names; **`/npc` choosing from the NPCs met so far**.

**The spike (2026-12-04, [results](docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md#spike-results-2026-12-04)):** the Alpine pgvector image took over a copy of the dev VM's real database with every index intact. Hybrid search (256-dimension vectors plus full-text over the question's rare words) found 12 of 14 test memories in the top three, against 5 for today's History search, in **0.63 s at about 200 sessions** on the VM's no-AVX CPU. Indexing is slow there (about 90 minutes for a long session), so **indexing may run on a remote machine while searching stays local** (Andy's gaming PC indexes about 45× faster, with identical vectors). The [protocol 6 wire inventory](docs/tracker/specs/2026-12-04-protocol-6-wire-inventory.md) is **frozen** (2026-12-04, six rows). Releases are in the plan above. **0.8.0 built (2026-12-05), released 2026-12-06** from [the build plan](docs/tracker/plans/2026-12-04-0.8.0-contract-and-recall-plan.md): every row served, Recall in the desktop app; what has and has not run is in [BUILD-STATUS](docs/BUILD-STATUS.md).

The earlier notes for Step H, including the likely wire shape and the tests that matter, are in [the detail file](docs/tracker/0.6.3-TO-0.7.1-ROADMAP-DETAIL.md#stage-16--campaign-memory-protocol-6-and-080-planned-2026-12-02).

---

## Stages 17 to 19: ideas, not scheduled

- ⚪ **Stage 17: Linux package repositories, served by the server.** CI builds and signs APT and DNF repositories per release line; the server mirrors and serves only its own line, behind an operator switch (`LINUX_REPOS`); a one-line setup from the download page. The server never holds the signing key. Design: [PACKAGE-DISTRIBUTION.md](docs/architecture/PACKAGE-DISTRIBUTION.md#server-hosted-linux-repositories-designed-2026-11-19).
- ⚪ **Stage 18: a self-signed certificate the app can pin.** For operators with no domain: the installer prints the certificate's fingerprint, the app asks the player to confirm it once (or the invite carries it) and then accepts only that certificate. Open: whether the voice library can pin, and whether phone browsers are worth supporting in this mode.
- ⚪ **Stage 19: several workers.** Let an operator with the hardware run more than one processing worker, with a fair share between tables. Today there is one worker per database and one table's sessions stay in recorded order. Open: whether a worker is tied to one backend.

---

## Future ideas

Parked on 2026-11-21 (Andy). **None is scheduled or designed enough to build**; each needs a design conversation first. Those marked _wire_ would need a protocol bump.

| Idea                                                                                                            | Needs         | Written down                                                                 |
| --------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------- |
| **Localise the app** (translate the interface; needs a string catalogue and a language setting)                 | probably none | [0.6.7 cleanup survey](docs/tracker/0.6.7-CLEANUP-SURVEY.md)                 |
| **Customisable global hotkeys**, a Hotkeys tab in Settings (Linux needs the Global Shortcuts portal on Wayland) | none          | [PLAYER-GUIDE.md](docs/guides/PLAYER-GUIDE.md)                               |
| Per-character languages and polyglot masking                                                                    | _wire_        | [CHAT-COMMANDS.md](docs/architecture/CHAT-COMMANDS.md)                       |
| Game Icons for RPG pictures lucide says weakly (audited 2026-11-25, not adopted)                                | none          | [ICONOLOGY.md](docs/architecture/ICONOLOGY.md)                               |
| A soundboard that pops out into a mixing-deck window                                                            | client only   | [PLAYER-GUIDE.md](docs/guides/PLAYER-GUIDE.md)                               |
| Web push for the phone web app                                                                                  | _wire_        | [MOBILE-WEB-APP.md](docs/architecture/MOBILE-WEB-APP.md)                     |
| The Admin quick-access screen (connection status, devices)                                                      | _wire_        | [.claude/intent.md](.claude/intent.md)                                       |
| Package-manager distribution (winget, AUR, Homebrew tap)                                                        | none          | [PACKAGE-DISTRIBUTION.md](docs/architecture/PACKAGE-DISTRIBUTION.md)         |
| Cloudflare TURN, Realtime SFU and Pages                                                                         | none          | [DEPLOYMENT-AND-TRANSPORT.md](docs/architecture/DEPLOYMENT-AND-TRANSPORT.md) |
| Cloud transcription providers beyond a remote Whisper                                                           | none          | [0.5 integrations](docs/tracker/0.5-INTEGRATIONS-AND-LOOT.md)                |
| Portrait art for the five storytellers; a shouts clip                                                           | none          | [0.6.0 record](docs/tracker/0.6.0-PROTOCOL-4.md)                             |
| A spoken consent cue (the cues are synthesised tones)                                                           | none          | [BUILD-STATUS.md](docs/BUILD-STATUS.md)                                      |
| The Anthropic Batch API                                                                                         | none          | [RECORDING-AND-SUMMARIES.md](docs/architecture/RECORDING-AND-SUMMARIES.md)   |
| **A Raspberry Pi 5 server** (Andy, 2026-12-08): ARM images, local transcription only, summaries remote or cloud | none          | [below](#a-raspberry-pi-5-server)                                            |
| **AMD and Intel GPUs** (Andy, 2026-12-08), including a mini PC's integrated graphics                            | none          | [below](#amd-and-intel-gpus)                                                 |
| Recording a lore narration in the web app                                                                       | _wire_        | Stage 16                                                                     |
| **A readable campaign export** (Andy, 2026-12-09): a campaign's story in open formats, for the DM to keep       | _wire_        | [below](#keeping-a-campaign-export-and-storybook)                            |
| **The campaign storybook** (Andy, 2026-12-09): one story written from every session, a parting gift             | _wire_        | [below](#keeping-a-campaign-export-and-storybook)                            |
| D&D Beyond game log sync and character backstories (they need a DDB login, which the current rule forbids)      | _wire_        | [DDB-SYNC.md](docs/architecture/DDB-SYNC.md)                                 |

### Keeping a campaign: export and storybook

**Wanted (Andy, 2026-12-09); not designed, not scheduled.** A campaign can run for years. When it ends and the characters
retire, the DM should be able to keep it, and give the players something to remember it by.

- **Readable export.** Today's [`.vttcampaign`](docs/architecture/CAMPAIGN-EXPORT.md) is the operator's tool for moving or
  restoring a campaign: rows of data in a zip, whispers included. This would be for people: Markdown files (a folder per
  session, the glossary, handouts with their pictures) that open in any editor or notes app, and perhaps one EPUB or PDF.
- **Two editions.** The players' copy holds only what the table could see. The DM's copy may add the notes and secrets.
  Whispers are in neither.
- **The storybook.** One story from 200 or more sessions, written in stages: session tales into chapters, chapters into
  arcs, arcs into a book, guided by campaign memory (who mattered, which threads closed). The DM picks the storyteller
  and can edit before sharing. It is a long job: run once in quiet hours, on a better model if the DM has one.
- **Worth doing early:** keep every tale and its title, and keep memory's evidence, since the book is built from them.
- **Who asks:** the DM from the app (so _wire_); today's export is command line only.

### AMD and Intel GPUs

**Wanted (Andy, 2026-12-08); not designed, untested.** Today the server's GPU option and the gaming PC bundle are
NVIDIA only. The mini PCs in the [hardware guide](docs/guides/HARDWARE.md) have integrated graphics, AMD's quite capable
ones especially, which could shorten transcription and summaries on the server itself with nothing more to buy.

- **Ollama:** AMD through ROCm (the `ollama/ollama:rocm` image) on [listed cards](https://docs.ollama.com/gpu), and
  Vulkan for Intel and other AMD chips from the standard image. Most mini PC chips are not on the ROCm list, so
  **Vulkan is the likely route** for them. Either needs the GPU devices passed into the container.
- **Whisper:** we would build our own whisper.cpp image with Vulkan, as we do for NVIDIA.
- **Both places:** a compose override for the server and one for the gaming PC bundle, chosen by the installer.
- **To find out first:** a spike on a real Ryzen mini PC, timing Whisper and a summary on CPU against Vulkan. Integrated
  graphics share the machine's memory, so check what is left for the rest of the stack, and that voice is unaffected.

### A Raspberry Pi 5 server

**Looks feasible, untried** (checked 2026-12-08). A Pi 5 with 8 GB and an SSD (not an SD card) could host a table. The
shape Andy wants: **Whisper is the only heavy AI on the Pi**, and summaries must go to a remote or cloud model.

- **Ready:** LiveKit, Egress, Ollama, cloudflared, Postgres, Valkey, Caddy and Node all publish ARM64 images.
- **To do:** build our four images for ARM64 too; publish our own Whisper image for ARM (upstream's is x86-64 only; our
  source-built one should compile on ARM, untried); let the installers accept ARM64 and choose this shape (no local summary model,
  no local fallback for summaries).
- **To decide:** Recall embeds each search on the server with a small model (`nomic-embed-text`, about 0.5 GB of
  memory). Keeping it is recommended; without it Recall would find words only.
- **To measure before promising anything:** Whisper `small.en` speed (a guess is about twice as fast as real time),
  and Egress's CPU load while recording a full table.

**Advanced audio, parked (Andy, 2026-11-30).** Triggers, the timeline editor, macros, FX macros, content packs and AI-generated sounds go beyond CLAUDE.md §13 and §19, so none is scheduled until Andy decides they are in scope: [AUDIO-PLATFORM-ARCHITECTURE.md](docs/architecture/AUDIO-PLATFORM-ARCHITECTURE.md), [SOUNDBOARD-REDESIGN.md](docs/architecture/SOUNDBOARD-REDESIGN.md), [VOICE-PRESET-REFACTOR.md](docs/architecture/VOICE-PRESET-REFACTOR.md).

---

## Out of Scope

Per [CLAUDE.md §13](.claude/CLAUDE.md) — not planned at any stage: an embedded browser or any page injection, browser extensions, a Docker-only deployment (native stays supported), an admin web UI, VTT features (maps, tokens, dice, sheets), video, Rust backend services, a hard dependency on any cloud service, a Spectator role, or a formal session state machine.

## See Also

- [.claude/CLAUDE.md](.claude/CLAUDE.md) — full architecture spec and constraints
- [docs/tracker/README.md](docs/tracker/README.md) — the build tracker: design, decisions and build record per stage
- [docs/BUILD-STATUS.md](docs/BUILD-STATUS.md) — what is built against what has really run
- [.claude/intent.md](.claude/intent.md) — current threads and the open design topics
- [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) — system diagram and module responsibilities
- [docs/architecture/RECORDING-AND-SUMMARIES.md](docs/architecture/RECORDING-AND-SUMMARIES.md)
- [docs/architecture/DEPLOYMENT-AND-TRANSPORT.md](docs/architecture/DEPLOYMENT-AND-TRANSPORT.md)
- [docs/architecture/STATE-AND-RESILIENCE.md](docs/architecture/STATE-AND-RESILIENCE.md)
- [docs/architecture/PACKAGE-DISTRIBUTION.md](docs/architecture/PACKAGE-DISTRIBUTION.md) — package-manager distribution (future idea)
