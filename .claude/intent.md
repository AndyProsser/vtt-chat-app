# Intent

Current goals and session-spanning threads for this repo — the "what are we doing right now and
why" that would otherwise live only in one machine's conversation history. Distinct from
`ROADMAP.md` (tracking-only, per `CLAUDE.md` §17 — detailed decisions belong in `docs/`, not
here or there). See also [memory.md](memory.md) for durable facts rather than active threads.

Update this file as threads open, progress, or close — stale entries here are worse than none.

## Active threads

_Refreshed 2026-12-03. The earlier threads are in [docs/archive/INTENT-HISTORY-2026-11.md](../docs/archive/INTENT-HISTORY-2026-11.md); [ROADMAP.md](../ROADMAP.md) and [docs/BUILD-STATUS.md](../docs/BUILD-STATUS.md) are the current record._

- **Stage 17 (0.9.x), protocol 7: in progress (2026-12-18).** 0.9.0 (2026-12-16) and 0.9.1 (Lore Import, 2026-12-17) are released. **0.9.2 is in dev builds** (`v0.9.2-dev.3`, deployed to Andy's dev server): the four-stage review (Notes diff, Memory, Handouts, Loot) with Accept and Decline icons on the desktop, names in the source's case, memory names as headings, handout cuts that keep code fences, and a GPU Whisper that waits for a busy GPU. Not released: that needs Andy to ask (changelog section, version bump, tag, draft). Next after 0.9.2: memory merge, flag and status (a minor bump); phone review icons; content export and the AI bridge. Plans: [0.9.2](../docs/superpowers/plans/2026-12-17-0.9.2-lore-review-stages.md).
- **Stage 16 closed with 0.8.5 (released 2026-12-15, Andy).** Titles for every session, a phone held sideways, one
  History list, `snowflake-arctic-embed:xs` as the default search model, and the outside review's fixes; no wire change.
  Next is Stage 17, 0.9.0, Lore Import (design approved 2026-12-15, below), then its protocol 7 wire inventory.
- **Stage 15, protocol 5 (0.7.0 to 0.7.2): closed 2026-12-04 (Andy).** 0.7.2 released the same day after Andy tested
  every item on real machines. The 0.7.x patch list (hot slots, voice presets as data alone, voice tuning, longer remote
  Whisper slices, LLM progress-watching) was dropped, not scheduled ([tracker](../docs/tracker/0.7-PROTOCOL-5.md)).
  Work on `main` from here ships in 0.8.0 unless Andy cuts a patch.
- **Campaign memory (0.8.0, protocol 6): design approved 2026-12-04** ([the design](../docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md)): Recall (DM-only, search-only, mid-session) is the headline; spiked 2026-12-04; the [protocol 6 wire inventory](../docs/tracker/specs/2026-12-04-protocol-6-wire-inventory.md) is frozen (2026-12-04; releases 0.8.0 contract + Recall, 0.8.2 memory grows, 0.8.3 the memory stress test and its fixes, 0.8.4 moments in the tale, 0.8.5 lore import). 0.8.0 to 0.8.4 are released and **0.8.4 is closed out (2026-12-13)** (0.8.3 on 2026-12-11, the memory stress test and AI quality; 0.8.4 on 2026-12-13, richer voice,
  moments in the tale, links to earlier sessions and the 24/7 fixes); next is 0.8.5, the memory and AI pipeline release, plus a faster Recall embedding
  model, and three problems captured from 0.8.4 use ([BUILD-STATUS](../docs/BUILD-STATUS.md#carried-into-085), [the three problems](../docs/superpowers/specs/2026-12-13-0.8.5-captured-problems.md)). Five small fixes joined it from the outside review
  and are **built and unit-tested (2026-12-14)**: the `/npc` Game Master mislabel, the condense call taking the repair
  ladder, a lost memory step being retried, the model name per chunk in the worker log on a real session, and the crash
  hole in the notes pass (each piece of transcript is checkpointed as it is read; added at Andy's ask,
  [design](../docs/superpowers/specs/2026-12-14-0.8.5-notes-checkpoints-design.md)).
  **Stage 16's checklist was audited against the code (2026-12-14):** three stale bullets (recall marks becoming
  memory, memory grown, glossary suggestions/`/npc` from the people met) had shipped in 0.8.2 and are now marked done;
  the lore pipeline was the only feature left open, and moved with 0.9.x to Stage 17 (2026-12-15); Stage 16 closed with 0.8.5 (released 2026-12-15).
- **Lore Import leads 0.9.0 (design approved 2026-12-15)**: a sources tray beside
  Campaign Notes, changes approved section by section, import and never invention, and disabled features hidden
  ([design](../docs/superpowers/specs/2026-12-15-0.9.0-lore-import-design.md)). 0.8.5 is now the memory and AI pipeline release.
- **Portability, premade loot and a DM's AI bridge: captured 2026-12-15** ([idea](../docs/superpowers/specs/2026-12-15-portability-and-dm-helper-idea.md)).
  Placement proposed, not yet agreed; six open questions. The portable content format is the Lore Import template (0.9.0).
- **Outside review: triaged 2026-12-14, nothing left open in it.** Andy's independent review brief was checked against
  the code before anything was accepted: three findings were already built, two risks do not exist, and five small
  fixes are in 0.8.5, all built ([the triage](../docs/superpowers/specs/2026-12-14-review-triage.md)) — the four adopted
  that day, plus the crash hole in the notes pass, added at Andy's ask that afternoon ([design](../docs/superpowers/specs/2026-12-14-0.8.5-notes-checkpoints-design.md)).
  The recording holds the processed voice, not the microphone, and stays that way (decided 2026-12-14). The next things
  it asks for are not code: the first real table's two-question rubric, and the blind voice A/B with the players
  ([ROADMAP](../ROADMAP.md#from-the-outside-review-2026-12-14)).
- **Welcome whisper and handout read marks (0.9.0, first): designed 2026-12-14** ([the design](../docs/superpowers/specs/2026-12-14-0.9.0-welcome-and-handout-reads-design.md)).
  Thirteen questions, every answer the recommended one: a player's first join gets a private persisted whisper (the DM's
  note, plus a card for the campaign's one Markdown welcome handout, pinned for players and unshareable), edits never
  resend (an explicit "send again to everyone" does), and every player's handout list marks what is read and what is new,
  like History. It is the first 0.9.0 work, sharing protocol 7 with the memory wire items; the protocol 7 inventory is
  written before 0.9.0 starts.
- **Andy will read the Bard on a real session:** the 0.8.4 tale prompts ask for the moments and set a spoken line as a
  `>` quote (styled as the app's pull-quote since 2026-12-13), but no session has been read back since; whether a local
  model finds the moments and invents none is open ([BUILD-STATUS](../docs/BUILD-STATUS.md)).
- **Real use:** the group stayed on Discord for voice after the first real session (2026-11-27), so audio quality is the
  top readiness bar ([READINESS.md](../docs/READINESS.md)).
- **Screenshots are stale on purpose:** retake them after the 0.7.x UI changes are complete (Andy, 2026-12-03).

## Design topics (1–4 are decided; 5–9 still open — ask Andy, don't resolve by writing code)

1. **Identity & access model** — _decided 2026-11-05:_ local accounts (email/password, magic
   links, optional OIDC); per-campaign DM + players; many characters per player, one active; DM
   **swap** (old DM becomes player, character suspended while DM and restored on swap-back, must
   be one quick action); invites by magic link / side-channel code / QR; first account = Admin;
   campaign creation CLOSED or OPEN; minimal admin UI (CLI-first; connection-status screen for
   DM/Admin); multi-use expiring invites; long-lived revocable sessions with offline-limit
   re-auth. Default offline/expiry limit **30 days** (CLI-configurable). **Open:** extra Admin
   quick-access actions beyond the connection-status screen (suggested: invite create/revoke + QR,
   device/session list with revoke, pending summary confirmations, storage/pipeline health).
   (CLAUDE.md §11.)
2. **Client ↔ server sync protocol** — _decided 2026-11-05:_ revive archived "Plan B" (Rust-owned
   WebSocket, bounded replay buffer, snapshot fallback). **WebSocket carries everything
   high-frequency or live:** events, presence, speaking, typing, audio-state changes, chat
   messages, recording status. **REST only for large, infrequent operations:** create user,
   password/profile changes, create campaign (character sync may go on WS). LiveKit carries media
   (and data events only where WS is a poor fit). **Draft defaults written** in
   [SYNC-PROTOCOL.md](../docs/architecture/SYNC-PROTOCOL.md) (Andy delegated; revisit after
   measuring): versioned envelope, auth as first frame, 500 events/10 min replay buffer,
   stats every 5 s in-session, online/offline only when idle.
   **Character data (decided):** import from a **public** DDB character URL ("copy character URL")
   for name, class, race, level, avatar only. Cobalt-cookie is out for players; an optional DM
   browser extension is a **possible future add-on** (Andy: yes, optional, later). Not in scope now;
   CLAUDE.md §13/§15 "no browser extension" applies until it's picked up.
3. **Records details** — _decided 2026-11-05_ (see RECORDING-AND-SUMMARIES.md): continuous
   campaign, start/stop/pause bookmarks, rich metadata for speaker attribution, no opt-out, only
   raw audio deleted after DM-confirmed summary, stale audio purged by rules (next session / age /
   free storage); cues on every status change incl. resume; Whisper model chosen by CPU-only vs
   GPU at setup (env/CLI override); standing consent collected at sign-up and stored in Postgres
   with consent-text version. **Open:** purge defaults. (Cue-ack storage is decided and built:
   server-side, 30-min expiry assumed — see RECORDING-AND-SUMMARIES.md "The consent loop as built".)
4. **Audio platform findings** — decided approach: manage per platform, aim for consistent
   behaviour; **Windows is the target, Linux and macOS are best-effort**. The audio spike spike still
   supplies the measurements (AEC/NS, device release on mute, unmute latency).
5. **Mobile SPA scope** — messages/RSVP/handouts only, or basic listen/talk too?
6. **Deployment tiers** — _decided 2026-11-07:_ Docker Compose on a VM/server is the primary
   path; native install is for advanced users; LXC is optional/at-your-own-risk. **AI backends
   (Whisper, LLM) may be local or a remote instance** (Andy's case: GPU in a gaming PC); a remote box
   being offline means jobs wait, then fall back to local CPU `small` (timeout + fallback both
   configurable). Remote AI speaks the **OpenAI-compatible API**; local AI is always configured as
   the fallback, uses a GPU if present (Admin told remote may be unnecessary). Docker first; native
   tier follows once Compose works. **Open:** compose layout details (LiveKit on host networking
   for UDP), Egress image/config.
   See CLAUDE.md §5.
7. **Server sizing** — minimum spec for voice + records; Whisper model default; what a GPU buys.
   Answered by the audio spike.
8. **Admin CLI shape** — instance bootstrap and invite flow depend on topic 1. Andy deferred the
   CLI (2026-11-05).
9. **Cloud-adapter seams** — which provider interfaces to define up front (transcription, LLM,
   TURN/ICE, storage) so adapters stay optional.

## Open questions / noticed in passing

- **Storytelling roles, personas and campaign memory (Andy's idea, 2026-11-17; storytelling (0.6.2)).** Pipeline as
  named roles with personas: Transcribe → Historian (scribe) → Storyteller (bard) → Chronicler (DM notes); the
  bard's persona is DM-configurable to suit the campaign's tone; a persistent campaign memory lets the bard connect
  places, NPCs and creatures the party has met before. More detail arrived the same day in two of Andy's memos (roles' outputs, five personas, memory shape, a campaign glossary for Whisper, his order of work) and is written into protocol 4 (0.6.0). Andy answered four questions the same day (personas embellish but keep the essence of the truth; the scribe's format need not be strict; DM secrets stay from the table, with an optional Campaign Notes page; one tale, one bard at the tavern) and wants `medium.en` and `qwen3.5:8b` tested on the VM (now 8 vCPU, 24 GB). Then: with the drunkard chosen **any** secret may slip (the DM chose it); DM Notes is a plain Markdown notebook with starter headings and picture/PDF attachments. **Build order is by protocol (Andy):** server-only steps A to G in 0.5.x, everything a person sets or reads from an app in one bump to protocol 4 (0.6.0), with the soundboard work; the table is in protocol 4 (0.6.0). `stage-9-hardening` was merged into `main` 2026-11-17 and work continues on `main`. DM Notes waits for 0.6; unreadable scribe output is retried (up to re-reading the transcript). **Guiding test (Andy):** playing comes first; never overwhelm DM or players with options or content; keep the table connected across weeks; DM recall superpowers ("Gary the Grumpy Gnome"). Step A done 2026-11-17: `medium.en` and `qwen3.5:9b` do not earn the default; the real fault was sampling (fixed on `main`: scribe 0.2, bard 0.7, no presence penalty; 4b keeps 24–26 of 26 facts), and a CPU without AVX needs a remote LLM. **Re-planned 2026-11-18, after 0.5.3 shipped (ROADMAP the 0.5 to 0.6.2 work):** the 0.5 hardening and integrations closed for building, their unverified parts moved to a new **Protocol 4 (0.6.0) = 0.6.0 (the one bump to protocol 4: loot re-drop and the confirmed flag, the soundboard, and the wire the AI work needs: persona setting, DM Notes, glossary, off-site notice) then 0.6.1 (verification and the end-to-end test)**; the storytelling work became **Storytelling (0.6.2), 0.6.2 onwards** (0.6.2 Claude connector + glossary into Whisper + corrections; 0.6.3 structured scribe + Chronicler; 0.6.4 memory + personas). 0.5.x is bug fixes only. Andy's bar: beat the table's memory and be fun; a wrong detail needs an in-world explainer, not a fix. The off-site notice shows only when Claude or a public-host remote is configured; a LAN gaming PC counts as local only. Decided 2026-11-18: the persona is the Bard's, a preset list, per campaign (one bard following the party around); memory read/correct waits for a later bump; DM Notes is one freeform Markdown page per campaign with view/edit modes, a right-hand heading sidebar, PDF/image attachments in a preview window, links in the default browser, no real limits, maybe a top-bar button (spec in protocol 4 (0.6.0)).
  designing anything.** Only captured, not decided.

- **Retire the old hub records?** Memory Hub still holds `vtt-chat-app-architecture-and-decisions`
  and `vtt-chat-app-state-resilience-and-overlay-gotchas`, which describe the old design. Andy
  wants to review before they're dropped. (A `vtt-chat-app-pivot-decisions-2026-11` record has been
  written to the hub alongside; supersede the old ones only on Andy's say-so.)
- **Naming.** The app is now **"VTT Chat"** (renamed 2026-11-11: Task Manager, Linux menu, macOS bundle, installer
  files, the Linux package `vtt-chat`). The repo and the internal binary are still `vtt-chat-app`; the repo name is
  not urgent, flag if a rename is wanted before a public release. Treat release file names as an interface
  (see PACKAGE-DISTRIBUTION.md).
- **Package-manager distribution** (winget, AUR, Homebrew tap, signed APT/DNF repos) is a **future idea, not
  decided**: [docs/architecture/PACKAGE-DISTRIBUTION.md](../docs/architecture/PACKAGE-DISTRIBUTION.md). Don't build
  any of it unprompted.
- **License/IP notice** in `README.md` was reworded (no longer embeds or scrapes DDB). Worth a
  glance from Andy.

- **Hints for the Campaign Graph, from the 0.6.5 pipeline-reliability interim fix (2026-11-26).**
  While fixing why a CPU-only job burned hours then failed, a few things fell out worth carrying
  into the knowledge-graph design pass
  ([CAMPAIGN-GRAPH-MEMORY.md](../docs/architecture/CAMPAIGN-GRAPH-MEMORY.md), where the
  fuller version of these notes now lives): `ai/src/lib/notes.ts`'s `NOTE_SECTIONS` is already a
  small, fixed schema of fact categories, a reasonable seed for the graph's entity/fact types;
  `ai/src/lib/memory.ts` already extracts durable facts and carries them forward as a flat list,
  which the graph is naturally the evolution of, not a parallel system; this fix's smaller
  note-taking chunks (12k → 6k chars) are also smaller, more addressable units, a head start if
  the graph ends up extracting chunk-by-chunk; and the fix's one real trade-off — asking the
  scribe to prioritise consequential events over exhaustive completeness, to keep calls fast on
  CPU — is specifically the kind of cost the graph is meant to make unnecessary, so it's a
  stop-gap worth revisiting once the graph exists, not a direction.
- **Deployment buildout (decided 2026-11-11, not built):** version rules (in force), server-chosen client builds with
  optional local mirror, container build workflow, and web-app-owned onboarding/auth (intent only; needs its own design).
  See [docs/architecture/VERSIONING-AND-DEPLOYMENT.md](../docs/architecture/VERSIONING-AND-DEPLOYMENT.md). Order: Wayland
  window fix, then server-controlled updates + container workflow, then web onboarding/auth, then the mobile flow.

## First run is browser-based (decided 2026-11-07)

Invite link → browser join page (create account, consent, join, app download + instructions) → the
app is install-and-sign-in only. See `docs/architecture/JOIN-FLOW.md`. The app needs a sign-in
screen, not a sign-up flow.
