# Earlier threads from `.claude/intent.md` (to 2026-12-02)

> **History**, moved here on 2026-12-03 when `intent.md` was cut down to what is active. It records the threads and re-plans of 0.2 to 0.6.7, including the move from the overlay design. Nearly all of it is built; the current plan is [ROADMAP.md](../../ROADMAP.md) and the current state is [BUILD-STATUS.md](../BUILD-STATUS.md).

## Earlier threads

- **Pivot: from DDB-overlay browser to self-hosted audio/records tray app.**
  Decided 2026-10-29; decisions confirmed and the docs rewritten 2026-11-05. The project had been
  paused; it is active again as of 2026-11-05.
  - **Done (docs):** `CLAUDE.md`, `ROADMAP.md`, `README.md`, `DEVELOPING.md`, `CONTRIBUTING.md`,
    `docs/CONVENTIONS.md`, all module READMEs, `docs/architecture/OVERVIEW.md` and
    `STATE-AND-RESILIENCE.md` revised; new `RECORDING-AND-SUMMARIES.md` and
    `DEPLOYMENT-AND-TRANSPORT.md`; the old design archived under `docs/archive/`.
  - **Done (code, the pivot cleanup (0.2.0)):** legacy `src-tauri` modules and the `remote-ddb` capability removed;
    `overlay-ui` → `panels-ui` (placeholder panel); `backend` `POST /api/session` removed (now
    `GET /api/health` + LiveKit token minting); `ddb/` is an empty stub; old DDB/session code is in
    `docs/archive/ddb-legacy/`; strict CSP, no remote origins. Toolchain moved to TS 7 / v0.2.0.
  - **Done (2026-11-05, away from the dev box):** the audio spike and the server core groundwork — platform-audio voice
    client, cue player, records pipeline library, identity/campaign domain, REST, WebSocket hub, Rust
    sync client, recording-consent loop. **Built is not verified:** see
    [docs/BUILD-STATUS.md](../BUILD-STATUS.md) for what has and hasn't run against real
    infrastructure.
  - **Next (when the dev box is back):** the verification list in BUILD-STATUS.md (Postgres, Valkey,
    two-machine voice test, Part B on a Linux server). Then the tray client (tray shell wiring).

- **The 0.5 hardening hardening for 0.5.2, on the `stage-9-hardening` branch (started 2026-11-16).** Andy asked for a hardening,
  performance and optimisation pass, built on a separate branch (not `main`) because many changes are expected.
  - **Done:** the idle-CPU cause (Docker health checks, not our code) and fix; the four one-shot containers removed.
    Details and measurements: `docs/architecture/DEPLOYMENT-AND-TRANSPORT.md` ("Start-up and idle cost"), BUILD-STATUS.md.
  - **0.5.1 (on `main`, tagged `v0.5.1-dev.2`):** the health-check fix, the transcription fix and the purge fix, picked
    from the branch. The branch itself is 0.5.2 (Andy, 2026-11-16: no protocol change, so it stays on 0.5).
  - **VM re-measured 2026-11-16 on `0.5.1-dev.2`:** containers 26.7% → 6.4% of a core, machine 52.8% → ~35%. The remaining
    27% is `dockerd`/`containerd` serving Andy's host monitoring agent (image list + inspects every 30 s over 52 images),
    not this stack. Andy pruned the images and had the agent's interval raised to 5 min (2026-11-16); updates now remove
    old VTT Chat images themselves (keep the running and the replaced version; `--keep-images` opts out).
  - **0.5.1 was released from `main` on 2026-11-16** (tag `v0.5.1`, draft until Andy publishes). 0.5.2 dev builds are tagged
    from this branch (`v0.5.2-dev.N`).
  - **0.5.2 was released from `main` on 2026-11-17** (tag `v0.5.2`, draft until Andy publishes): `stage-9-hardening` was
    fast-forwarded into `main`. It includes the mixer audio engine as the default and the Windows popup freeze fix, **neither
    confirmed on Windows after the change**.
  - **Next:** confirm the popup fix on Windows; run a whole records job on the VM's new images; then the rest of the 0.5 hardening (platform parity, the 8-hour soak, packaging), which needs real machines.
  - **Summaries are a story, not minutes (Andy, 2026-11-16):** "a heroic retelling of key events, even the dumb ones that
    were an epic fail"; "glorious feats and humiliating fumbles", "dry wit and gallows humour"; short, not War and Peace;
    "the full transcript is searchable, but the story is what will be remembered". Built as **scribe then bard** (Andy
    agreed): facts extracted as fully as possible first, the tale told from the notes.
  - **Who reads what (Andy, 2026-11-17):** players get the tale only; the GM gets the tale and the scribe's notes; the
    transcript is for the operator (to reprocess) and for the GM in dev mode ("install dev builds enabled"). Built:
    notes stored (kind `notes`), transcript and its search hits DM-only at the API, the desktop app shows them only with
    dev builds on, the phone has no transcript view. The tale need not include every player or NPC, just the key ones.
    The DM brief stays (Andy: it is quicker to scan than the notes); the notes are folded behind a button. Dev mode is
    enforced by the app, not the server (Andy). Stays 0.5.2 although a 0.5.1 player's transcript request is now
    refused (Andy accepts the error: nobody uses the app yet).
  - **Summary model: `qwen3.5:4b` for both roles** (confirmed by Andy 2026-11-17, in place of granite4.1:3b).
    `OLLAMA_STORY_MODEL` can split the roles.
  - **Security pass (2026-11-17, Andy: go ahead, but keep LiveKit open to the LAN and remember not every install has
    HTTPS or Cloudflare):** containers drop capabilities, Whisper/Ollama/cloudflared pinned, HSTS written by the
    installer only after a real certificate is seen. The `ufw` rule for 7880 and Valkey's missing password were left
    alone on purpose (DEPLOYMENT-AND-TRANSPORT.md).
  - **0.6.0 is the one bump to `PROTOCOL_VERSION` 4** (protocol 4): loot re-drop and confirmed flag, the soundboard, and the wire for the AI work. 0.6.1 is verification; the AI work (storytelling (0.6.2)) is 0.6.2 onwards.

- **The table features table features — server first, then UI.** Decided 2026-11-07, in build order:
  - **Whispers:** DM↔player and player↔player, **private to the two** (the DM cannot read player↔player).
    Never in the shared replay stream; delivered only to sender and recipient; persisted; history is
    viewer-filtered in the store itself.
  - **Handouts/maps/images:** files on a server volume (type + size limited, served through an
    authenticated API, per-handout visibility), metadata in Postgres. Text snippets are handouts with a body.
  - **Party split:** one LiveKit room, the DM controls who hears whom (per-participant subscription
    control); **all groups are recorded** as normal tracks; only private whispers are excluded. Isolation
    is cooperative, not cryptographic (a tampered client could self-subscribe) — fine at table trust level.
  - **Soundboard:** a mini version of [thaumaturgy.app](https://thaumaturgy.app/) with **the DM's own
    library**: sounds (with several takes so a button doesn't repeat), boards of buttons (one-shot or
    loop), scenes of up to 12 layers (looping or random), per-player volume. The DM's client decides
    what plays; the server relays validated DM events and keeps the "now playing" state for late
    joiners. Clients play locally (never through the SFU, so never in the recording).
  - Remaining small ones (loot with atomic claim, session schedule + RSVP + stored notifications) use
    plain defaults, listed in docs/architecture/TABLE-FEATURES.md when built.

- **Re-plan after storytelling (0.6.2), 2026-11-21 (Andy): testing becomes quality validation (0.6), the next protocol bump the 0.6.3 to 0.6.7 polish.** protocol 4 and storytelling (0.6.0 to 0.6.2) are
  closed for building. Everything built and never run for real moved to **Quality validation (0.6), Quality Validation**
  ([QUALITY-VALIDATION.md](../architecture/QUALITY-VALIDATION.md)): led by a **30 to 60 minute synthetic session**, a real
  multi-voice session (one Game Master, five players) **written for the test** (Andy's choice, 2026-11-21), spoken by TTS voices
  into the real system and scored against the script. Rendered audio is never committed. Harness built on the dev PC, baseline
  and soak on the VM, one real Linux desktop client in the room, cloud runs wait for Andy's go. Every wire
  change waits for **The 0.6.3 to 0.6.7 polish, 0.7.0 (protocol 5)**, which is not completely designed: step H (memory in the glossary, lore
  import, DDB backstories) is the only designed item. Polyglot, web push and the Admin quick-access screen are **Future ideas**
  (Andy, 2026-11-21). The roadmap was slimmed the same day: detail moved to `docs/tracker/`, the legacy record to `docs/archive/`. The old quality validation and the 0.6 polish (Linux package repositories,
  self-signed certificate) are now **15 and 16**. Order: Quality validation (0.6) first, on protocol 4, so fixes ship as 0.6.x patches; then 14.
  - **2026-11-22: tale/notes/brief prompts retuned after Andy read session 1's output back.** All three were "not wrong, just
    too much detail" (Andy's words): the tale and the Chronicler's brief should be a 1–3 minute read, and the scribe's notes
    should summarise events and actions, not retell the transcript line by line. Done: `TALE_CAP_WORDS` 250/350/500 (was
    400/800/1200), the Chronicler's brief 150–250 words (was 200–300), `NOTES_MAX_WORDS` 2,000 (was 3,000) now shared across
    a chaptered session's chapters instead of each reaching it alone (the gap QUALITY-VALIDATION.md's first live run found).
    Not done: re-running session 1 (or another) against the retuned prompts to see how it actually reads — do that before
    trusting the numbers.
  - **2026-11-22 to 23: session 4 run twice, a real bug found and fixed, quality validation (0.6) nearly closed.** First attempt crashed on
    a fixture bug (`/dm` vs `/tell`; the live runner now logs a refused composer line instead of stopping). Retry completed
    but every speaker's word accuracy was low — not Whisper (ruled out by replaying the real recorded tracks directly
    against the remote server outside the live run), but the test harness's synthetic client never re-acknowledging the
    recording after the session's scripted mid-session pause, so the backend correctly refused to keep capturing anyone
    (fixed: `infra/records-smoke/e2e/client.ts`; **not a product bug** — the real app's cue policy already handles a live
    resume). Re-run clean: word accuracy 0.88–0.98, glossary 78%, 29 of 30 facts, tale/brief/notes lengths holding at full
    scale (254/235/3,174 words). `v0.6.2` released and published 2026-11-22, VM updated. Five small UI fixes shipped from
    Andy using the app live (handout multi-window + sizing + title, `/do` no longer repeats the name, per-player volume
    out of the hover card). Found, not fixed: the desktop app's automatic Away not clearing on its own (GNOME, Wayland);
    temporary diagnostic logging added (`away-watch.log`), needs a new dev build to catch it in the act.
    **Andy's manual sweep, 2026-11-23: accepts cloud AI, OIDC, iOS Safari/Firefox, Windows Edge/Firefox/Chrome, the Linux
    AppImage, the macOS Intel build, and Linux/Windows audio** — untested-here items expected to work, issues to be
    treated as bugs rather than blockers. **Quality validation (0.6)'s one remaining gate is chunking** (designed, not built); full detail
    in [BUILD-STATUS.md](../BUILD-STATUS.md#quality-validation-06-close-out-2026-11-22-to-23-session-4-validated-end-to-end-andy-accepts-the-rest)
    and [READINESS.md](../READINESS.md). Also parked for the 0.6.3 to 0.6.7 polish (likely needs a wire change): a tabbed session-history
    view (Tale/Heroes/Story/Notes, a popout) and search results naming their session and opening straight to the match.

- **Re-plan, 2026-11-24 (Andy): a no-wire polish stage goes ahead of the protocol bump, and the stages after it moved down one.** New **The 0.6.3 to 0.6.7 polish**
  (0.6.3 small, 0.6.4 larger, all on protocol 4): fonts and icons first (a font for every chat language, one icon set for both apps,
  design in `docs/architecture/ICONOLOGY.md`, plan in `docs/tracker/plans/2026-11-24-typography-and-icons.md`), then language spans in
  handouts and tales, the tabbed History view, the phone app's storyteller picker and GM Notes, and ops tooling. The protocol bump is now
  **Protocol 5 (0.7.x) (0.7.0)**, led by campaign memory (Step H and the knowledge-graph proposal, to be designed together) plus `/npc` and the other
  wire loose ends; the three idea stages are **16, 17, 18** (Linux repositories, pinned self-signed certificate, several workers). Any
  earlier note in this file that says "the 0.6.3 to 0.6.7 polish" for the protocol bump means today's protocol 5 (0.7.x). Chunking is built and merged (in
  `0.6.3-dev.1`); the real-session re-run is quality validation (0.6)'s last gate. The DDB game log (session metadata, never chat) needs a decision on
  logging in to D&D Beyond before it can be designed.

## Resolved

- **WebKitGTK/NVIDIA homepage crash and blank-render investigation** (two bugs found and patched
  upstream-style; a third blank-render issue left unrooted) — moot with the embedded browser gone.
  Archived in `docs/archive/`. Revisit only if a _local_ panel ever blank-renders on Linux+NVIDIA.
- **The overlay work (archived) Plans A/B/C** (overlay compact view, WS layer, conditions) — superseded; Plan B kept
  as a reference for topic 2.
- **Local player identity not exposed to the overlay** — moot; the overlay is gone.
- **`.claude/` restructure (2026-09-09).** Moved root `CLAUDE.md` → `.claude/CLAUDE.md` and added
  this file and `memory.md`, mirroring `HomeLab`.
