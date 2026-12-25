# Changelog

All notable changes to the desktop app and the server, one section per **release**. Dev builds
(`-dev.N`, `-rc.N`) are not listed here; they are collected into the release they lead up to. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [semver](https://semver.org/).

**Every release must have its section here before it is tagged.** The release workflow uses that section as
the GitHub release notes and refuses to build a release without one. How to write it:
[docs/guides/RELEASING.md](docs/guides/RELEASING.md).

## [Unreleased]

### Added

- **Links from your notes.** Lore Import now works out how your people, places and things are connected, after each
  Transmute and from a new **Find links** button for what you imported before. The links appear in the Glossary and on
  the memory map. They are yours alone until a session brings the same connection up: nothing taken from your notes
  reaches what players read.
- **A link you delete stays deleted.**
- **A Memory map button in the toolbar,** beside Campaign, for the DM.

### Fixed

- **The memory map is readable with something selected.** The sentences printed on the lines, which the card already
  lists, are gone, and only the selected entry and its neighbours are named.

### Known limits

- Finding links asks the AI about your notes piece by piece, so a large import takes a while on a small server. It can
  miss connections, and it can get one wrong: check them, and delete what is not so.

## [0.9.5] - 2026-12-25

A desktop app release: a memory map for the DM, and hotkeys you can change. No protocol change.

### Added

- **A memory map for the DM.** The **Map** button in the Campaign window, or `/campaign map`, draws the Glossary's
  people, places and things and the links between them, with find, kind filters and a session-by-session timeline that
  plays. Desktop only, and read-only. It works with the server you already run.
- **Two new keys.** **Ctrl+Shift+H** opens Help. **Ctrl+Shift+Q** hangs up, sets you Offline and closes the windows.
- **Your own hotkeys.** A new **Settings → Hotkeys** tab shows the keys for push to talk, mute, showing or hiding the
  window, ending an aside, Recall, Help and Hang Up, and lets you change or clear them.
- **Push to talk from any window.** Hold **Ctrl+Alt+V** while muted to talk; letting go mutes you again.
- **Global keys on Linux with Wayland,** through the desktop's own shortcuts service. The desktop asks you once to
  allow them.

### Fixed

- **Push to talk works again.** Holding Left Ctrl had stopped doing anything in an earlier release, while the app still
  said to use it. The key is now Ctrl+Alt+V.
- **Enter connects** in the "Connect to Voice Channel?" box.
- **Ctrl+Shift+P works.** It had done nothing for some time; it now shows or hides the main window.
- **Colours follow the theme everywhere.** Search matches, links, Recall results, muted labels and the private-talk
  marks asked for colours no theme had; they now use each theme's own, in light and dark.
- **The Campaign window shows why Notes or the Glossary failed to load.** The message was drawn out of sight.

### Known limits

- On Wayland the keys are changed in your desktop's settings, not in the app. On GNOME the Hotkeys tab has an
  **Open settings** button; other desktops have no button.
- A key that another program already uses may be accepted and never arrive, with no warning.
- Lines on the memory map come from recorded sessions only. A campaign built with Lore Import shows its entries
  without lines until a session teaches them.
- The memory map cannot yet zoom by region, city and district, and entries cannot be merged, flagged or moved on it.
- Wayland keys have been tried on GNOME only, not KDE. Push to talk has not yet been tried on Windows or macOS.

## [0.9.4] - 2026-12-22

### Security

- **LiveKit 1.14.1**, the voice server's security release: tokens, tracks and requests are checked more strictly. The apps
  need no change. Take the new `compose.yml` (or run the installer) and restart to get it.
- **Ollama 0.40.25, whisper.cpp 1.9.6 and cloudflared 2026.12.2**, the current releases of the smaller services (none lists a
  security fix). The CPU Whisper image keeps its pinned build; the CUDA, no-AVX and native Whisper builds use 1.9.6.

### Added

- **Small previews of handout pictures.** The server makes a 480 px preview of each handout picture when it is saved, and
  the handouts list and the phone app load that instead of the whole file, so a list of maps opens quickly and uses far
  less data. Opening a picture still loads the whole thing, so a map zooms sharply. A picture saved before 0.9.4 gets its
  preview the first time it is asked for. An app on an older server keeps working the old way.
- **A picture's longest side is kept to 4096 px.** A bigger one is reduced when it is saved; one within the limit is
  stored exactly as uploaded.

### Changed

- **The logs can use your time zone.** A new install takes it from the machine's own zone (or from `VTT_TZ` if you set
  it before running `setup.sh`). On an existing server, take the new `compose.yml`, then run
  `vtt-admin config set VTT_TZ Australia/Perth` (your own zone) and `docker compose up -d`. It applies to the logs of
  Caddy, LiveKit, Egress, Valkey, Whisper, Ollama and cloudflared; the default stays UTC. Postgres, the backend and the
  worker stay on UTC on purpose.
- **Avatars are resized when saved,** to a 256 px square, whatever app sent them.
- **The server-down message is clearer, and everything that needs the server is switched off.** The banner has an icon and
  says what happened on one line and what to expect on the next. The top bar's sound, handouts, inventory, history and
  campaign buttons, the mute button and the status pill are greyed out until the server is back; Settings still works.
  The tray menu does the same (only Show VTT Chat and Quit still answer), and so do the global keys for push to talk, unmuting, ending an aside and Recall. Muting always works, so a microphone that is open when the server drops can still be closed; the panel key works too.

### Known limits

- A GIF's preview is a still (its first frame); the full picture still animates.
- Old pictures keep their original size on disk; nothing is converted when you update.
- Pictures brought in by campaign import or Lore Import are not reduced to 4096 px; their preview is made the first
  time it is asked for.

## [0.9.3] - 2026-12-20

Characters get portraits, the session records notice how the party came out of a fight, and both apps say when the
server is down. Protocol 7, as 0.9.0 to 0.9.2. **A server must be on 0.9.2 before updating** (see Changed).

### Added

- **The app says when the server is down.** After 10 seconds without it, the desktop app and the phone app show “Can’t reach the server”, grey what is on screen as last seen, and on desktop show your status as Offline, holding back chat messages (your text is kept) and recording controls. Both reconnect by themselves, and if voice gave up during the outage and the server is back within 10 minutes, the desktop app puts you back as you were (after longer you click Online yourself, so a microphone never opens in an empty room). A server that loses power is now noticed in under a minute.
- **Characters get a portrait, and the bard uses it.** A few short lines on how a character behaves and looks: written from the backstory on a linked D&D Beyond sheet (`DDB_SYNC=1`), noticed from what the character did in two or more sessions, or typed by the player or DM. A character's own tale draws on all of it; the session tale picks up one line each from two characters, taking turns. The lines are on your character card, and the DM also opens them from the player rail. A line read from a sheet does nothing until the player or DM accepts it, because it can give away a secret in other words; the DM's brief says whose are waiting. The DM's brief ends with **Character hooks** (the secrets and loose threads found in the backstories) and at most one gentle note a session about a sheet with little written on it. The backstory itself is never shown, never searched and never given to the bard. Needs the server on 0.9.3 and AI switched on. With a cloud or off-network AI, backstories are sent to it, and the app says so.
- **Sessions notice how the party came out of them.** With D&D Beyond sync on (`DDB_SYNC=1`), each player's linked character is read when a recording starts, every 5 minutes while it runs, and when it stops. The DM's brief ends with where everyone stood (hit points, conditions, what was spent, what changed since last session), and remembers the low point and what was spent even if a rest or a level-up wiped the sheet before the recording stopped. It can only see what players update on D&D Beyond as they play. The tale may work in how someone looks or carries themselves, never a number, and uses the appearance the player wrote on the sheet. Nothing is added for a character whose sheet never moves, which is normal if you track hit points on paper, and nothing changes without sync or a public linked sheet.
- **A GPU is set up by a script, with the models chosen for the card.** `./gpu.sh` on a server with its own NVIDIA GPU, or `remote-ai/setup.sh` on a separate GPU machine, looks at the card and picks Whisper, the language model, its window and its cache from the card's memory. It writes `.env`, prints the exact `vtt-admin` commands for the server, and has `--pull` (fetch the model), `--check` (test the result) and `--dry-run`. The two work the same way and use the same images and settings, so moving a GPU from a separate machine into the server changes nothing else. Only the 8 GB row is measured; the other sizes are estimates and the script says so. New guide: [GPU-BOX.md](docs/guides/GPU-BOX.md).
- **The Whisper CUDA image is published with each release** (`ghcr.io/andyprosser/vtt-chat-whisper-cuda`, for GTX 10-series to RTX 40), so a GPU machine pulls it instead of compiling for 30 minutes. The scripts use it when it exists and otherwise build it, only for the card in the machine.

### Changed

- **The AppImage install on the download page reads as two steps**: download the file, then run the quick-install command.
- **The server can only be updated to this version from 0.9.2.** The 80 database migrations up to 0.9.2 are now one. A server, or a restored backup, from before 0.9.2 stops at start with a message and changes nothing: run 0.9.2 once, then update.

### Security

- **Valkey 9.1.5**, which fixes several memory-safety bugs announced on 2026-12-09. In a Docker install Valkey listens
  only on the server itself. Take the new `compose.yml` to get it.

### Known limits

- Character state and portraits have been tested by automated tests and against public character sheets, not yet
  through a real game. Read the DM's brief and the tale after your first session.
- The server-down screen has not been tried against a real outage. When the server is down, handouts, loot and history
  are not greyed out; they fail with their own message.
- Hit points and spent resources are only as current as what players update on D&D Beyond.
- LiveKit stays on 1.13.11; its 1.14 security release is planned next, after testing with recording.

## [0.9.2] - 2026-12-18

Lore Import's review, in four stages, with a new name for the button. Also Stream Deck status keys, a connection report
for operators, and a one-line AppImage install. Update the server first, then the apps follow by themselves. There is no
change to how the apps and server talk to each other, so 0.9.1 and 0.9.2 work together. Operators with a GPU Whisper
should rebuild its image (see Fixed).

### Added

- **Stream Deck buttons for your status.** `--action toggle-away` switches between Online and Away (nothing when you are
  Offline), and `--action toggle-offline` joins voice from Offline or leaves it from Online or Away. Both do what the
  tray's Status menu does, so the microphone reopens on return from Away and a failed join goes back to Offline. Neither
  opens the main window.
- **A Stream Deck button for the chat.** `--action open-chat` brings the main window forward, opening it if it is closed
  or hidden. It is the one deck action that opens the main window.
- **`vtt-admin connections`: what a player's connection did, for when something is wrong.** Your server now keeps 7
  days of each player's voice link (round trip, jitter and loss, about every 30 seconds, and every bad one) and of when
  they came online, went offline, and joined or left voice. `connections` shows each player's drops and how bad their
  link was over the last day (`--hours` up to 168, `--campaign`), and `connections --user <email>` lists one person's
  drops and bad stretches in time order, so "why did they drop on Tuesday?" has an answer. It is numbers only, is deleted
  with the account or campaign, and needs no setting. No wire change: the apps already sent these reports.

### Changed

- **The AppImage install on the download page is one command.** Download the file, paste one line, and the AppImage gets its menu entry and icon. The page now says what the script does (it stays in your home folder and needs no sudo) and names the tray library for Debian, Ubuntu and Fedora. The old "install libfuse2 if it will not start" advice is gone: the AppImage was checked on a clean Ubuntu 24.04 and runs without it. The script also checks for that library and prints the command to install it if it is missing.
- **Lore Import's "Build" is now "Transmute".** The button, "Transmute again", the **Transmutations** list (it was Builds), the progress text and the email all use the new word, in both apps. It is turning a jumble of material into something ordered, which you then review. Only wording changes: nothing about how it works, and the apps and servers still understand each other.
- **Lore Import's review goes through four stages, and says Accept and Decline.** The suggestions are grouped into **Notes**,
  **Memory**, **Handouts** and **Loot**, with a pill for each stage that has something waiting and how many. **Notes**
  shows your whole note with each change marked in place: what it replaces in red above what it writes in green, one
  decision per change, and long unchanged stretches folded away. **Loot** on the phone is one screen of tick boxes:
  everything starts ticked, and one button adds what is ticked and declines the rest. The note comes before any "which
  source is right" question. On the desktop every suggestion, loot included, is a card with **Accept** and **Decline**
  icons at its top right, and **Accept all** sits beside the title. "Skip" is now **Decline** (on the phone, **D**
  instead of **S**); a declined suggestion still stays declined.

### Fixed

- **Lore Import writes notes for every part of a long file.** A small AI model often skipped the notes and only listed names, so a long document produced a thin note. A part of the file that comes back with no note is now asked once more, for notes only. It costs one extra request for each such part.
- **Lore Import finds the handouts you laid out under your own headings.** A heading such as `### Handout 1 — The Job` is now read directly: the handout is what is written under it, up to the next heading or rule, with a `**Title:**` line used as its name. Before, finding them depended on the AI noticing them in the right part of a long file, and a small model often did not. Names you wrote in capitals (`CINDER GALLERY`) are now suggested as `Cinder Gallery`.
- **Lore Import no longer suggests handouts or loot you already have.** A handout whose words match one
  you already have is left out, and so is loot already on your prepared shelf by name (loot you have dropped can be found
  again). A different handout that only shares a title with one of yours is still suggested. Accepting a suggestion and
  building again no longer offers it a second time.
- **Lore Import's desktop review no longer overflows.** A handout with a long unbroken line (a hand-drawn map, say) pushed
  the card past the dialog's edge; it now wraps or scrolls inside its card. Memory names are written as headings
  ("Fire Snake", "The Crown's Song"; small words like "of" stay lowercase). A handout cut from inside a code block
  keeps its opening ``` line, so it no longer renders as one block of code.
- **Lore Import writes names the way your material does.** Loot and memory names the model handed back in lowercase
  ("hel's coin", "gem of brightness") now take the capitals your source gives them ("Hel's Coin"); a capital is only ever
  added, and one that is there just because a sentence starts is ignored. The same loot named twice, in any case or by two
  sources, is one suggestion. A handout whose only title is a handout number ("Party Handout 2", a reference in your
  prose) is no longer cut out, and a loot description that is the DM talking to themselves ("thematically perfect…") is
  left off.
- **A GPU Whisper waits for a busy GPU instead of failing.** The idle-start front for a Whisper on a GPU machine
  (`whisper-idle.py`, used by `compose.gpu.yml` and `remote-ai`) could not load its model while Ollama held the GPU
  (a Lore Import build, say), gave up with a 503, and the status page showed Transcription as Offline. A request now
  waits, trying again every five seconds for up to fifteen minutes (`WHISPER_START_WAIT_SECONDS`,
  `WHISPER_START_RETRY_SECONDS`), and each failed try asks Ollama to unload its model (`OLLAMA_URL`, set for you in both
  compose files), which it does as soon as its running job ends. The status page's check no longer loads the model or
  waits, so an idle or queued Whisper shows as Ready. Rebuild the Whisper image on the GPU machine to get it.

### Known limits

- Lore Import's notes and names still depend on the AI model. A small one sometimes splits one person into two
  ("Elder Maerin" and "Elder Maerin Deadsnow"); everything waits for you to accept it, so a duplicate is one Decline.
  A handout under a heading that says "Handout" is read without the model; one the model has to find may be missed.
- On the phone, the loot ticks start again from ticked if you leave the Loot stage and come back. The note's changes are
  marked by colour as well as by the strike-through, and the phone's "out of date" note has no Transmute again button.
- `vtt-admin connections` shows numbers only; there is no screen for it, by design. It keeps 7 days.
- The Linux AppImage still needs the AppIndicator library for the tray icon: the install script checks and tells you.

## [0.9.1] - 2026-12-17

Lore Import: bring the notes you already have into your campaign. Update the server first, then the apps follow by
themselves; 0.9.0 and 0.9.1 work together, but Lore Import needs both on 0.9.1.

### Added

- **Lore Import tidies itself, and emails you when a build is done.** Once a build has read a source and you have
  accepted or skipped every suggestion from it, the source is archived: out of the way of the next build, still yours,
  still searchable in Recall. A new **Builds** button beside the review one (web app and desktop) lists every build you
  ran, newest first, with a pill for how many of its suggestions are still to review (or "Reviewed", or its progress
  while it reads). Open a build to see its files: **Restore** one, **Move to Notes** (a picture or a PDF becomes a Notes
  attachment) or delete it. **Cancel** a build that is running, or **Delete** a finished one, and the suggestions still
  waiting from it go too (ones you already accepted stay) and its files return to the Build screen to be built again. The server deletes an archived source 30 days after it
  was archived; the operator can change that with `LORE_ARCHIVE_DAYS` (0 keeps them until you delete them). If the server
  has mail set up, you get one email when a build ends: how many suggestions are waiting (or that nothing new was found,
  or that it could not finish), with a link. It never contains your material. Accepted suggestions never depend on their
  source, so deleting one does not undo them.
- **Lore Import on your phone, and in a desktop browser.** Open **Lore import** from the web app's menu (or from
  Notes) and talk into it: tap to record, tap to stop, and it uploads and names itself. Add files, a photo or some
  text beside it and press Build. The suggestions are behind the button by the title, which counts how many are waiting,
  and come one at a time. Each Accept or Skip is saved as you tap
  it, so you can do five on the couch and finish on your computer. Recording needs the site on HTTPS, and the page has
  to stay open while you talk; if the phone locks, what you said so far is added.
- Lore Import takes the audio phones and browsers record (WebM, and MP4 from iPhones and Android recorder apps), and
  up to ten recordings can wait for transcription at once.

- **A server can have the AI without recording.** `get.sh --ai` (or `--ai-remote` for models on another machine) runs
  Lore Import and search by meaning with no recording and no recording container. Existing installs keep the shape they have.

- **Lore Import (DM).** A **Lore Import** button in the Campaign window's header (beside Recall) opens its own window,
  laid out like the phone's: a big record button, Add files and Paste text, your sources, and Build at the bottom. Add text or Markdown files, or paste what
  you already have (also Word files, PDFs, pictures, and voice memos, which are transcribed and their audio then
  deleted), or press the microphone and talk, and press **Build**. The server's AI reads it, adds the people and places it is sure of to your
  memory (hidden from players) and leaves the rest as suggestions to accept or skip. You get a notification when it is
  done. A letter or poster in your material is offered as a handout draft, a picture as a picture handout, treasure as
  prepared loot, and where two sources disagree you are asked which is right. Nothing reaches a player until you share
  or drop it. Needs a 0.9.1 server with AI on.

- **More Stream Deck buttons.** `--action` also takes `toggle-recording`, `toggle-recording-pause`, `toggle-soundboard` and
  `stop-sounds` for the DM, and `toggle-handouts` and `toggle-loot` for everyone. `--status` gains `status`: online, away
  or offline.

### Changed

- **A tidier status page.** Everything reads as pills and bars instead of sentences. On a server with the AI on it also
  shows whether transcription and summaries are answering and where they run, as Local, Offloaded (another computer on
  your network) and Cloud pills (naming Anthropic or OpenAI), each with a hover explainer, or Disabled. It also shows CPU,
  memory and disk in use. The page is public, so these are too; no addresses or model
  names are shown. A remote AI box that is switched off shows as Offline and does not count as a problem.
- **The web app's menu** is grouped for the DM: Campaign and Invites & Requests, then Notes, Welcome and Lore import. Back
  buttons there are an arrow.

### Fixed

- **Far fewer false handout suggestions.** Lore Import no longer offers a handout that is only a title, a DM tracker or
  checklist, a magic item's stat line, a whisper for one character, or anything under a DM-only or whisper heading.
  Quoted words on a memory suggestion now show as Markdown on the desktop and the phone, not as raw `*` and `>` marks.
- **Lore handouts were far too greedy.** A suggested handout could run on past the end of the real handout and take
  the DM's own notes and secrets with it, and headings and tables of the adventure were suggested as handouts. A
  handout now stops at the next heading or rule, is found only in the part of the source the model was shown, and a
  suggestion that is only a heading, or is already contained in another, is dropped. The model is also told plainly
  that advice, checklists, tables, stat blocks and anything DM-only are not handouts. The review now shows a
  suggestion's Markdown formatted instead of as raw `**marks**`. Sources already built are not re-sorted: skip the
  suggestions you do not want, or restore the source and build again.
- Saving your notes no longer overwrites something that changed on another device while you were editing, such as a
  suggestion you accepted on your phone. You are asked first.
- **The `/` command list is compact again.** The longest descriptions wrapped onto two or three lines; every command
  now fits on one. The voices are listed once you type `/voice` and a space.
- **The tray icon shows what you are doing.** Grey when you are not in a call, green in a call, amber while Away and red
  while the session is recorded, with a slash through the dot when you are muted. It used to show green outside a call,
  amber for muted, and nothing for mute while recording. `vtt-chat-app --status` reports the same thing in a new `state`
  field, for a Stream Deck button.

### Known limits

- Lore Import needs the AI switched on for the server. How good the suggestions are depends on the model; that is why
  everything except plainly named, new people and places waits for you to accept it.
- A scanned PDF has no text to read, and nothing reads the words in a picture. Both can still be kept as sources.
- A narration is transcribed by the server's Whisper: on a small CPU that takes a while, and names are often misheard.
  You can correct the transcript before you press Build.
- **Record** needs the microphone to itself: mute or leave voice first. There is no recording from the web app.

## [0.9.0] - 2026-12-16

The first release of 0.9: handouts that show what is new, a welcome for new players, loot prepared ahead, more from the
message box, and a Linux app that updates itself. It is protocol 7, so **the server and every app move to 0.9 together**:
a 0.8 app cannot join a 0.9 server. Lore Import and the rest of the 0.9 work follow in patches.

### Added

- **Control the desktop app from a Stream Deck or a keyboard shortcut.** `vtt-chat-app --action toggle-mute` (also
  `end-aside` and `open-recall`) acts on the app that is already running, and `vtt-chat-app --status` prints whether it
  is connected, in voice, muted or recording, and how many messages are unread, as one line of JSON. On Linux with
  Wayland this is how you get a mute key that works in other apps.
- **Handouts show what is new.** Every handout you have not read has a small dot; open it for two seconds, or have it
  scroll into view for two seconds in the list, and the dot goes. The Handouts button and the phone's Handouts tab show
  how many are unread (the DM has no count; a handout you share is already read by you). The dot is per person, so
  yours never changes anyone else's. Existing handouts count as read after the upgrade, so nobody opens to a wall of dots.
- **A welcome whisper.** The DM writes one welcome note (Manage tab on the desktop, **Welcome** in the phone's menu) and
  every player is whispered it when they join, with a card for the campaign's one **welcome handout** (Markdown, pinned
  for players, who cannot unpin or archive it, and never shared or hidden by hand). Saving the note the first time sends it
  to everyone already at the table; later joiners get it on joining; editing sends nothing; **Send again to everyone** is
  the one deliberate repeat. It looks like a whisper the DM typed, and only the players see it in the chat. Deleting the
  handout leaves old cards saying it is no longer available.
- **Loot prepared ahead.** The DM can prepare an item or a pile of coin and drop it later. A prepared item is invisible to
  every player. On the desktop `/loot prep 50gp` (also `20sp`, `5cp`, a bare number is gold) or `/loot prep Shortsword`
  prepares it and `/loot drop` lists the shelf (or `/loot drop <name>` / `/loot drop 50gp`; something never prepared is
  dropped straight onto the table). The Loot panel has a **Prepared** section (DM only) where a custom item's name and
  text can be reworded as it drops; the phone's Loot tab has the same shelf. For a player `/loot prep` and `/loot drop`
  do nothing and show nothing.
- **The server says what it can do.** `GET /api/version` now carries `features`, the optional features this server runs,
  so an app can hide what a server does not offer instead of showing a button that fails (`useServerFeatures` in the
  desktop app). All off by default except what is built.

- **Open things from the message box (desktop).** `/handouts` and `/history` open those screens for everyone. The DM
  also has `/sounds` (sound effects and voices), `/campaign` (notes and glossary) and `/recall <words>` (Recall, already
  searching; offered only where the server runs it). The DM's commands do nothing for a player.

- **A `.deb` or `.rpm` install updates itself (Linux).** Click the update, type your password into your desktop's own
  password box, and the app restarts into the new version. Cancelling changes nothing. 0.9.0 itself is installed by hand
  one last time. An operator needs nothing new: the update sync offers the packages once the server is on 0.9.0.

- **Voices and scenes from the message box (desktop, DM).** `/voice giant` changes your voice and `/scene tavern` starts a
  scene, each with a list to pick from once you type the space. `/voice` or `/scene` on its own stops it, and
  `/sounds stop` stops every sound, the scene and the voice at once.

### Changed

- **The `/` command list is grouped** by what you are doing (In character, Talk, Loot, Run the table, Open, Status), with
  a DM tag on the DM's own commands, on the desktop and the phone. The DM is no longer offered `/dm`.
- **Protocol 7.** Apps and servers must match on 0.9, as for every MINOR. New routes: `POST …/handouts/:id/read` and
  `/unread`, `GET`/`PUT …/welcome`, `POST …/welcome/send` and `/handout`, `POST …/loot/prepared` and `…/loot/:id/drop`;
  new fields: `read` on a handout, `unreadHandouts` on a campaign, `card` and `welcome` on a chat line, `droppedAt` is
  `null` for prepared loot.

### Fixed

- **A server no longer offers the previous version's app after a major or minor upgrade.** The update feed kept the last
  release it had found until a release of the new line replaced it, so an upgraded server with no release of its own yet
  went on offering (and linking to) an app it would turn away. The sync now takes it down, and a feed with nothing to
  offer answers "up to date" instead of failing the app's update check.
- **Players are not stranded on the first dev build of a new version.** Until a MAJOR.MINOR has its first full release,
  a server with dev builds switched on (`UPDATES_INCLUDE_DEV`) offers its newest dev build to every player, whether or
  not they turned on "Include dev builds": it is the only app that can talk to that server. The full release takes over
  when it ships.
- **The `/` picker no longer drops out halfway through a command.** `/lo` showed nothing until `/loot ` was typed in full
  (and `/vo` the same for `/voice`). "Prepared" and "Dropped" confirmations are now a short toast instead of a message
  beside the message box.

- **The Update button shows that it is working.** It greys out and says "Updating…" while the update downloads and
  installs; the one in Settings used to do nothing visible.
- **History rows are three lines on the phone again.** The two-line row put the chapters and heroes beside the date
  only when they fitted, so rows differed from one another. Every row now stacks the title and status, the date, then
  the counts, closely spaced, as on the desktop.

### Known limits

- **Lore Import is not in this release.** It is planned for 0.9.1. The unused lore routes from 0.8 are gone.
- **A `.deb` or `.rpm` install takes 0.9.0 by hand**, one last time, and updates itself from the next version. The `.deb`
  update has been tried on Ubuntu; **the `.rpm` update has not been run on a real system yet.**
- **`--status` prints nothing in a plain Windows console**, because the app is a windowed program there. It works where
  the output is read through a pipe or redirected to a file.
- **Ctrl+Shift+P (toggle panel) does nothing.** This is not new in 0.9.0.

## [0.8.5] - 2026-12-15

### Added

- **Every session gets a title.** The storyteller was asked to head each tale with one and usually forgot, so most
  sessions were listed by their date. A tale that comes without a title is now named with a short call of its own. For
  sessions already recorded, the operator runs `vtt-admin recording title` once: it names every untitled session and
  leaves the tales' words alone.
- **A faster search model for servers without a graphics card.** Recall now reads for meaning with
  `snowflake-arctic-embed:xs` (45 MB) by default: on our old test server it indexed a passage in 1 second instead of 10
  and searched as well on our test questions. A new install uses it from the start. A server that already has AI
  settings saved keeps `nomic-embed-text` until the operator runs
  `vtt-admin settings set ai.recall.model snowflake-arctic-embed:xs`; every campaign is then indexed again, and Recall
  searches by words until that is done. `ai.recall.model nomic-embed-text` goes back.

### Changed

- **History reads the same on the phone and the desktop.** Each session shows its title in bold, when it began and
  how long it ran, and how many chapters and heroes its tale holds, with the status as one coloured word (Ready,
  Processing, Waiting, Failed, Recording) where it used to be spelled into the line. The desktop stacks them in three
  lines; the phone uses two, the title and status above, the date and the counts below. On the phone an
  unread session has a gold border (it reads when you open it, and you can mark it unread again from inside), and
  Mark every session as read shows how many are unread, as it does on the desktop.
- **The phone app uses a phone held sideways.** In a short, wide window it fills the screen with a one-line header,
  a low tab bar and the members down the side, so the chat gets about two thirds of the height instead of a line or
  two, with Get the app and the menu at the right-hand end. Upright phones and desktop browsers look as before.
- **A phone has the burger menu on every page.** Account, Download, Help, the status page and the pages before the
  tabs showed the desktop's row of links on a phone; they now show the same menu button the chat has (Chat, Download,
  Account, Help, Status). A computer keeps the row of links.

- **The headphones switch says what it does to the room.** With it on, a headset microphone can sound very slightly
  roomy: that is the band above 12 kHz that echo cancelling used to take away along with the room's ambience, not a
  fault. The app and the Player guide now say so.
- **A memorable line in a tale now looks like one.** The line the table will remember is set as the app's pull-quote —
  the narrative face, a little larger, on a warm tint with soft corners — in the tale, a chapter and a hero's tale, and
  in the phone app too, instead of as slightly indented prose. Quotes in the DM's brief, the notes and handouts use the
  same shape.
- **The voice-test flask reads as an icon.** The button that opens the voice test (Settings → Audio, before **Voice
  tone**) no longer wears a gold outline; the ring shows only while the test is open.
- **Ollama is now 0.40.22** in the Compose bundle and the remote AI bundle (was 0.40.19; 0.40.20 to 0.40.22 are llama.cpp
  and MLX bumps, new models, and a fix so a malformed registry reply can no longer crash the server). Update with
  `vtt-admin updates` or by pulling the new image, and give the first load of a model afterwards time.

### Fixed

- **A session's notes survive a crash.** The scribe's notes are now saved piece by piece as each part of the
  transcript is read, so a job that dies at hour five of a long session resumes where it stopped instead of reading
  the whole session again. `vtt-admin recording reprocess` still reads the transcript afresh, so a new model or
  prompt takes effect.
- **The Game Master is named correctly in the tales.** When the DM's first line of a session was an `/npc` line, the
  character's name could be taken for the Game Master's, and the tales were then told as if that character could never
  appear. The DM is now named from the campaign itself.
- **A session no longer loses its campaign memory quietly.** If the memory step failed, the job still finished and only
  `vtt-admin jobs` said why. It is now asked once more before it gives up, and a session whose entries were saved but
  whose Recall marks were not is no longer reported as lost. A dropped database connection is not taken to mean the
  entries were saved.
- **A shortening pass a model refuses no longer fails the session on its own.** When the notes were too long and the
  first model kept refusing to shorten them, the job failed while the operator's other models sat idle. The shortening
  now takes the same repair ladder as the notes it shortens.
- **The worker log names the model that answered each part.** `docker compose logs worker` now says which model wrote
  each part of a session, so a run that used more than one model can be read back. `vtt-admin jobs show` keeps showing
  what the job is doing.

### Known limits

- **A server that already has AI settings saved keeps `nomic-embed-text`** for Recall, because a default cannot reach
  settings the operator has already stored. Switch it with
  `vtt-admin settings set ai.recall.model snowflake-arctic-embed:xs`; every campaign is then indexed again, which takes
  a while on a CPU-only server (about a second a passage), and Recall searches by words only meanwhile.
- **Sessions recorded before 0.8.5 have no title until the operator runs `vtt-admin recording title`.** A DM cannot edit
  a title (that needs a wire change, so it waits for 0.9.0).
- **The phone layouts were checked in a desktop browser sized as a phone, not yet on a phone.** A phone held sideways, the
  two-line History rows and the burger menu on the other pages are the places to look.

## [0.8.4] - 2026-12-13

**Richer voice, and tales that remember the moments.** Your voice is now sent at up to 128 kbps, a new **I use
headphones** switch stops echo cancelling taking the top off everyone's voice, and a 44.1 kHz headset no longer loses it
in the conversion. The tales now look for the beats a table remembers — a natural 20 that saved the party, a spell that
went wrong, a line someone said — and set a memorable line apart as a quote; a quiet session gets none. The DM brief now
ends with **From earlier sessions**, built from campaign memory with no AI call. A recording survives a server restart,
and a long session no longer loses players after a break. Operators get `vtt-admin jobs pause`, `resume`, `clear` and
`user delete`, scheduled backups, and a server that reconnects to a dropped database instead of stopping. The app opens
History faster, uses far less memory for handout pictures, and no longer redraws the chat when someone mutes. No protocol
change: a 0.8.3 app works with a 0.8.4 server and the other way round. **Operators:** update the server; a small
database update runs on its own at start, and Compose installs pick up log rotation the next time the stack is started.
**Players:** update the app for the voice, recording and History fixes.

### Added

- **AI tuning guide for operators** (`docs/guides/AI-TUNING.md`): where processing time goes, how to check the
  model runs fully on the GPU, the 8-bit KV cache, the context window, picking models and a reviewer, and how to measure a
  change.
- **Moments in the tale.** The tales now look for the moments a table remembers: a natural 20 that saved the party, a
  natural 1 on an easy task, a spell that went wrong, a line someone said. They are told as part of the story, and a
  memorable line is set apart as a quote, so it stands out and is easy to find in History and Recall. A quiet session
  gets none. Takes effect for sessions processed or reprocessed after the update.
- **Links to earlier sessions in the DM brief.** After each session the DM brief ends with a "From earlier sessions"
  section: every person, place, group or thing that night's notes name and that the campaign met before, when it was
  first met, what was known of it before that night, and up to two of its links to other entries (a link found that
  night is marked "new tonight"). It is built from campaign memory alone, with no AI call, so it cannot invent a link
  and adds nothing to processing time. The Chronicler's own words are left exactly as written, and a reprocess replaces
  the section instead of adding a second one. Recall searches it with the rest of the brief. Nothing for the DM to do.
- **`vtt-admin user delete <email>`** removes an account, such as a test account. It refuses the last Admin and anyone
  who is a campaign's DM (swap the DM role or delete the campaign first), and asks for `--yes`. Their memberships,
  characters, sign-ins and the invites they made go; chat, handouts and loot they left in a campaign stay, with no author.
- **`vtt-admin jobs pause` and `jobs resume`.** Pausing stops the server starting any new AI job (processing a session,
  Recall's indexing) until you resume, so you can swap a model or use the GPU for something else. The job already
  running finishes first (the command names it, with how to cancel it). Sessions that end meanwhile wait in the queue,
  and deleting or purging recordings still works. `vtt-admin status` and `jobs list` say when the queue is paused.
- **`vtt-admin jobs clear [--older-than <days>]`** removes done, failed and cancelled jobs older than 7 days (or the
  days given) from the job list. It always keeps the newest finished job, and a failed session that is still holding
  its table's later sessions back (retry or release that one instead).
- **"I use headphones" (Settings → Audio).** Switch it on if you wear headphones or a headset. It turns echo cancelling off, which was cutting the crisp top off everyone's voice, the main cause of the "thin" sound in early tests. Leave it off on speakers, or the table hears itself echo. Takes effect the next time you join voice.

### Changed

- **Tales leave the real world out.** A phone ringing, a break, the Game Master or the players as people no longer
  turn up in the session, chapter and character tales. The storyteller is told to keep to the story, and any sentence
  that still mentions a phone, a computer, the Game Master (by role or by name), the players or a bathroom break is cut.
  A campaign whose world has phones or computers (its memory or the DM's notes use the word) keeps them. Dice and rules
  are only asked to be told as what they did, not cut. The scribe's notes and the DM's brief are unchanged, so the DM
  still sees that the table stopped for a call. Takes effect for sessions processed or reprocessed after the update.
- **Natural and Broadcast voice tones are a little brighter**, to give back some of the top end the noise filter takes away.
- **Richer voice.** Your voice is now sent at up to 128 kbps, up from 64 kbps. That matches a Discord server with one boost level, where Discord's default is 64. The DM's soundboard and a character voice sent on its own track also go up to 128 kbps (they were at 48). The app no longer stops sending in quiet moments, which could clip the start of soft words, trailing breaths and quiet background music. Each player uploads at most about 0.13 Mbit/s more, and recordings grow with the better quality.
- **Clearer sound on 44.1 kHz headsets** (common for Bluetooth and some USB headsets). Converting between the headset's rate and the call's now keeps the top of the voice instead of dulling it, both for your microphone and for what you hear. Headsets that run at 48 kHz are unchanged.

### Fixed

- **Long sessions stay recorded after a break.** After the first half hour, a recording that was paused and resumed
  (including the automatic pause when the table goes quiet), a private aside that ended, or a player whose voice
  reconnected could quietly stop capturing everyone for the rest of the session. Everyone who heard the start cue is
  now recorded until the recording stops. Recordings from before the update are not affected.
- **A server restart during a session no longer ends the recording.** The recording's state (started, paused, resumed,
  stopped) and who heard the start cue are now saved in the database before anything changes, and read back when the
  server starts. If every player's audio kept being written while the server was away, the recording simply carries
  on. If any of it stopped, it comes back **paused**, with a note in the table's chat; everything said before is kept,
  and the DM resumes when ready. A paused recording stays paused. Every app plays the start cue again as it reconnects,
  and nobody new is recorded before they hear it. If the DM can't change the recording because the database is down,
  the app says so instead of showing a state that was never saved.
- **Stopping a recording can't be left half done.** All audio files end at once, and if the server or LiveKit fails
  part-way the stop is retried (also after a restart) until every file is kept and the session goes off to processing.
- **The server no longer stops when the database drops a connection.** A database restart or a dropped idle connection
  used to stop the backend (dropping chat and ending the recording until it restarted) and the records worker. Both now log it and reconnect.
- **Server logs no longer grow forever (Docker Compose).** Every container's log is now rotated: at most five 20 MB files
  each. Operators: it takes effect the next time the stack is started with `docker compose up -d`.
- **Sign-in can't be used to slow the server down.** One address trying many different accounts is now limited too
  (60 attempts in 15 minutes), not just each account.
- **A stuck ffmpeg or Whisper no longer holds up processing forever.** Each run has a time limit (an hour for
  transcribing, less for the rest) and stops at once when the job is cancelled. Cutting the pieces Whisper listens to
  again is also much faster on long sessions.
- **The database stays lean on a server that runs for years.** Sign-ins revoked or unused for 90 days, sign-in links a
  week past expiry, notifications read 90 days ago and finished AI jobs older than 30 days are now removed daily. A
  signed-in app no longer rewrites its sign-in on every request (at most once a minute).
- **Scheduled backups (operators).** `backup.sh` and `backup-native.sh` take `--keep N` (keep only the newest N) and
  `--schedule daily|weekly|off` (04:00, keeping 4 unless told otherwise; the output goes to the system journal). A backup
  that fails part-way is never left looking complete. See the Operator Guide, "Back up and restore".
- **Large uploads and downloads use less server memory.** A player's upload to a DM-only place (handouts, GM notes,
  lore) is refused before it is read, and handout and GM-notes files are sent as they are read from disk.
- **Opening a session in History is lighter.** The server no longer reads the whole transcript every time someone
  opens a session, and a change to who is at the table is worked out once for everyone.
- **A Valkey restart no longer floods the server log**: one line a minute while it is down, and one when it is back.
- **A minimised window stops its timers** (the microphone meter, clocks) on every system, as a closed one already did.
- **The desktop app recovers from an internal error instead of failing on and on.** One fault inside the audio engine
  or the app shell no longer makes every later use of the same part fail.
- **Chat stays smooth with a busy table.** Someone muting, going away or coming online no longer redraws every line of
  chat in the desktop app.
- **The memory stress tool** (for developers) now creates a cast member whose address is the tail of an existing one
  (`a@example.com` beside `stress-mira@example.com`), and sets up a fixture with no characters or storyteller, such as
  the committed example, instead of crashing.
- **A misheard name waits for the DM instead of becoming a new person.** When the transcript mishears part of a
  known name ("Pen Hollow" or "Alaric Pen Hollow" for Ser Alaric Penhallow), campaign memory now holds it as a
  suggested merge on the known entry, as it already did for one-letter slips, instead of making a second entry first.
- **News about the DM's own glossary entries is no longer lost.** The AI never changes what the DM wrote, but until
  now that meant anything a session said about such a person or place was simply dropped (a promised fee, a new
  title). It now shows on the entry as a suggested update, which the DM accepts or dismisses in the glossary.
- **Other names in campaign memory no longer start with "also"** (the AI copied the word from how memory shows them).
- **The Light noise filter no longer makes voices thin and phasey.** Light blends the filtered voice with the original, but the filter's output runs 10 ms late, and the two were mixed out of step. That cut deep notches every 100 Hz, a hollow "car radio" sound with a faint echo. They are now lined up. Standard and Strong were not affected.
- **Two tables can record at the same time without losing anyone's first minute.** The recording service was refusing
  new files when several people started together, as if each one used half a CPU core; it now counts what a voice file
  really costs. If someone who heard the start cue is still not being recorded after a minute, the table's chat says so
  and the server keeps trying. One refused start no longer holds up everyone after that person.
- **A slow voice server can no longer delay a stop.** Checks were piling up behind a slow or unreachable LiveKit, so a
  stop could wait behind them while the files kept recording past the stop cue. Now each table has at most one check
  waiting. A stop also finds and stops any file whose start timed out but did begin, and a file that never finishes is
  given up on after 30 minutes so processing goes ahead with what was saved. Starting a new recording right after a
  stop no longer waits for the old one's files.
- **The DM is told when a session can't be processed.** It used to show only as "processing failed" in History, while
  the table's later sessions quietly waited behind it. The DM now gets a notification; the recording is kept and the
  operator can retry it.
- **History opens fast however many sessions a campaign has.** The session list, search and the weekly email read the
  summaries in one go instead of every summary's full text one session at a time. The app also refreshes the list once
  per burst of changes, not after every reconnect, and not at all while its window is hidden. Opening a session reads
  only the part of its timeline it shows.
- **Handout pictures use far less memory.** A window keeps the last 12 pictures instead of every one opened for as long
  as the app runs. The handouts list loads a picture only when it scrolls into view, and keeps a small copy (480 pixels
  wide) instead of the whole file. Opening a handout still shows it at full size.
- **Recall finds a smaller campaign's passages by meaning on a server with several campaigns**, and editing DM notes
  or a handout no longer re-reads and re-indexes every PDF: only what changed is indexed again.
- **Whispers stay in the app after a reconnect at a busy table** (they went missing after 200 lines of table chat).
- **The server fails fast instead of hanging when the database is slow**: waiting for a connection, a single query and an
  idle transaction each have a time limit, so a recording start or stop is refused and can be retried instead of hanging.
- **The cap on tables recording at once** (`recording.max-tables`) can no longer be passed when two DMs start at the
  same moment.
- **Background tasks say when they fail** (reminders, the weekly email, D&D Beyond sync, cleaning up unused pictures):
  one line in the server log, at most once an hour, instead of nothing.
- **A campaign export carries each recording's consent record**, so the audit trail (who heard the start cue) travels
  with the recording when a campaign is exported and imported again.

### Known limits

- **The richer voice has not been heard yet.** It was measured with a synthetic voice, so how much richer it sounds,
  whether 128 kbps reaches the far end, and a 44.1 kHz headset on the new resampler are still to be checked on real
  headsets.
- **Moments in the tale has not been through a real session.** The prompts changed and the steps around them are tested,
  but whether a local model finds the right moments, and invents none, is unknown until a session is processed or
  reprocessed. Keeping table talk (a phone ringing, the DM as a person) out of the tales is in the same state:
  unit-tested, not yet seen on a live table.
- **Links to earlier sessions has not been read on a real campaign.** It is built from memory alone, and its
  first-met date is the recording's start in UTC.
- **A restart in the middle of a recording has not been drilled** with a real LiveKit and Egress (a `kill -9` of the
  backend); it is unit-tested. Two tables recording at once is also untested on a real server.
- **`jobs pause`, `jobs clear` and `user delete` work in tests, not yet on a live server**; deleting a test account is
  the first real use. A cancelled job not holding up the table's later sessions is unit-tested only.
- **Scheduled backups** (`--schedule`, `--keep`) write and remove their cron file in tests; the first scheduled run on a
  real server is still to come.
- **A misheard name with a different title added** (`Captain Pen Hollow`) still becomes a new entry rather than a
  suggested merge, and the spelling match can pair relatives (`Lady Ashgrove` beside `Lord Ashgrave`).
- **A session that fails for good** now tells the DM, but the table's later sessions still wait until the operator
  retries or releases it.
- **Global shortcuts still do nothing on Linux with Wayland**; use the tray menu.

## [0.8.3] - 2026-12-11

**Better tales from long sessions.** The records worker now checks its own notes, tales and memory against what was
said, repairs what it gets wrong, and keeps a several-hour session's people and places in campaign memory. Tales read
more cleanly: speech in plain quote marks, and no fragments left where an unsupported sentence was cut. Operators get
`vtt-admin jobs cancel`, `restart` and `show`. No protocol change: a 0.8.2 app works with a 0.8.3 server and the
other way round. **Operators:** update the server; a small database update runs on its own at start. **Players:**
the 0.8.3 app is the same as 0.8.2 apart from its version number.

### Added

- **Stop or restart a summary job (0.8.3).** `vtt-admin jobs cancel <id>` stops a queued or running job within a few
  seconds, abandoning the model call in progress, and marks its recording failed. `jobs restart <id>` cancels it if needed
  and queues it again from the start with the current settings. `jobs show <id>` shows one job in full, including what it
  is doing right now, so a slow job can be told from a stuck one. `campaign delete <id> --yes --cancel-jobs` deletes a
  campaign whose sessions are still being processed, instead of refusing. A cancelled job does not hold up the table's
  later sessions. The database update runs on its own when the server starts.

### Changed

- **Tidier tales (0.8.3).** Speech in a tale is now in plain quote marks, not a mix of italics and bold, and cutting an
  unsupported sentence no longer leaves a fragment behind, such as a stray bullet point, half a bracket or the
  second half of a quote.

- **Tales and notes repair themselves (0.8.3).** The records worker now checks its own work: a stretch of talk with almost nothing in it is no longer put to the model (which used to invent a story for it), names and quotes the model made up are cut from the notes, and a tale that names someone the notes never held is written again once and then trimmed. When a model aborts, repeats itself or answers badly, the job tries safer settings, then half the text, then the next model in `OLLAMA_FALLBACK_MODELS` (default `llama3.2:3b`, or `llama3.1:8b,qwen3.5:4b` with a GPU), and each retry of a job starts one model later. `vtt-admin jobs list` and `status` say what was repaired and by which model. Nothing changes for players or the DM.

- **Long sessions reach campaign memory (0.8.3).** A session of several hours used to teach memory nothing, without any
  sign of it, because its notes were too long for the model in one go. The memory step now works through them in parts.
  When a session teaches memory nothing at all (rare), `vtt-admin` says why: nothing of note, names waiting for the DM to
  check, parts that could not be read, or the error.

- **Memory connects sessions (0.8.3).** After each session, campaign memory looks back. A name that was misheard
  into an entry of its own is offered to the DM as a merge, and accepting it folds the two together, names, links and
  all. Entries from this session that look related to older ones are checked: the same one under another name becomes a
  suggestion, and a connection becomes a link. Nothing is merged without the DM.
- **A remote AI server keeps the work (0.8.3).** With summaries on a remote server (a gaming PC's GPU), a model that
  struggles with a session now hands over to the next model **on that server**, not to the main server's CPU; the tale
  check and a job's retry stay there too. Set the order with `vtt-admin settings set ai.llm.fallback-models
model-a,model-b`. A remote that refuses (401, 403, 404) falls back to local straight away instead of after the wait. A model that
  chokes twice in one session is skipped for the rest of it, rather than retried on every chapter.

- **The Intel Mac build is on demand.** A release now builds Windows, Linux and Apple silicon; the Intel Mac installer (always the slowest build) is built by running the Release workflow by hand with **mac_intel_only**, or for every release by setting the repository variable `BUILD_MAC_INTEL`. Until one is built for a version, an Intel Mac keeps the version it has ([releasing](docs/guides/RELEASING.md)).

### Security

- **`vtt-admin config show` no longer prints a Cloudflare token.** It hid passwords, secrets and keys but not tokens,
  so `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_TUNNEL_TOKEN` were shown in full. Anything with TOKEN or CREDENTIAL in its
  name is now hidden too. If you ran `config show` on a server that has one, and the output was shared, logged or
  screenshotted, rotate the token in Cloudflare. `vtt-admin update` installs the fixed script.

### Known limits

- **Table talk can reach a tale.** Chatter at the table (a phone ringing, dice totals, the DM's name) is in the
  transcript, and the bard sometimes tells it as part of the story.
- **Long sessions take a while.** A 23,000-word session took about 50 minutes on a GTX 1080, and longer on CPU only.
- The fix for half-quotes left by a cut is unit-tested; the rest of the tidier tales was checked on a reprocessed
  long session.

## [0.8.2] - 2026-12-09

**Memory grows.** Campaign memory now learns relations and open threads, every AI call gets a short ranked package
instead of a growing pile, Recall and History share one search, and the DM gets a glossary screen showing what memory
knows. Also new tray menu icons and honest voice status. No protocol change: a 0.8.1 app works with a 0.8.2 server and
the other way round. **Operators:** update the server; the first start re-indexes each campaign's tales in the
background. **Players:** update the app for the tray, status and Linux fixes.

### Added

- **Memory learns more (nothing to switch on).** Each session's memory call now also writes **relations** (one line
  between two entries, "sold the party a forged map"; one fact per pair, updated when it changes) and **threads** (open
  questions the party follows) beside people, places and things. A name the model gives that is **nearly one already known**
  ("Osrick Fennwater" for "Osric Fennwater") no longer makes a second entry: it waits as a suggestion (the glossary
  screen lists it to accept or dismiss). What the DM **opens in Recall** is taken into memory by the next
  session's job: opened entries count as recalled, and an opened passage no entry names yet is shown to the memory
  step (only text a player could read).
- **The glossary screen shows what memory knows.** Each entry shows its one-line description (editable; what you write
  stays yours), how many sessions it was heard in and the last one, and its links to other entries (delete a wrong one).
  A new **Suggested updates** list holds what memory left for you: a spelling it was unsure of ("may also be said
  Osrick Fennwater": accept makes it another name for the entry, dismiss is remembered) and a new description for your
  own entry. It uses an existing route with an optional field, so a 0.8.1 app and server still work together.
- **Usage counters (operator, off by default).** `vtt-admin settings set usage.counters on` has the server count, per
  day and campaign, how often features are used and by how many people; `vtt-admin usage show` lists them and which
  were never used, `usage export` writes CSV, `usage clear --yes` deletes them. Counts hold no text, name or account
  (a day's "how many people" uses a salted hash deleted when the day ends), come from requests the server already
  handles, and stay on your server. Nothing in the app or the wire changes.
- **`/npc-say` and `/npc-do`.** The DM's character commands are now two plainly named ones instead of `/npc` with a hidden `do`; the name list opens right after either. `/npc` and `/npc do` still work. For the DM, `/say` and `/do` stay the default as for a player, with the character forms listed right after them as choices.
- **`/npc-say` and `/npc-do` offer the people memory has met.** After the names you have spoken as, the DM's suggestions list the
  campaign's people (from the glossary), so someone the sessions taught can be picked before you have played them.

### Changed

- **One search for Recall and History.** Both now read the same index, so the same words find the same moments. **Recall
  now finds the tales** (the session, chapter and hero summaries), which it did not before. A player's History search
  still reaches only the tales (and a handout shared with the whole party, later): the index records who may read each
  passage, and a search filters on it before ranking. For the DM, a spoken hit in History names when it began but no
  single speaker, because it is now a stretch of dialogue.
- **Searching words works with Recall switched off.** The words are always indexed; switching Recall off only drops
  search by meaning and the Recall panel. Switching it on later re-embeds the campaign.
- **Upgrading** adds the tales to the index of each campaign in the background (embeddings for the tales and chat only;
  nothing else is redone), and chat lines sent during a session now know their session.
- **Memory feeds the AI a short, ranked package (nothing to switch on).** The tale, the Game Master's brief and the
  memory call are each given the few entries that matter now, cut to a word budget (about 250, 400 and 600 words), instead
  of every entry the notes happened to mention. Ranking weighs a mention in tonight's notes most, then how recently and how
  often an entry was seen, how often the DM opened it in Recall, and whether a quest or thread is still open. Entries come
  with up to two relations; the tale never gets a DM-only entry or a relation touching one.
- **Whisper is told the names the sessions have learned.** A person, creature, place, group or item seen in two sessions
  (or opened in Recall) joins the starting prompt after the DM's own terms, so it is heard right the next time.
- **An entry the sessions learned is visible to the table only while a table passage names it.** After each index,
  entries are linked to the passages that mention them; one named only in DM Notes, an unshared handout or DM lore
  becomes DM-only and stays out of tales until something the table heard names it. The DM's own entries are never changed
  by this. Passage ids now stay the same when the same text is written again, so saving unchanged DM Notes loses nothing.
- **A slow local AI call is judged by whether it is still going.** The local model's answer is read as it arrives: a call
  is given up on only after a long silence (20 minutes before the first words on a slow CPU, 3 minutes between words after
  that), the 45-minute ceiling stays, and the worker's log says every minute how far it has got.
- **Tray menu:** every item has a small icon in the menu's own icon column (on Windows, with no empty gap before the text). They are grey, except status (the same dot in green, amber or grey) and recording (red dot, amber pause, or a grey ring when not recording, shown to players too); Mute and Unmute show different icons. **End Session** moved into the DM's **Recording** menu and shows only after a
  recording stops. The DM keeps **Hang Up** while recording, greyed until the recording is stopped.
- **Recall's clear button** is on the left of the search box, the same on every system (Windows hid it).

### Fixed

- **A failed voice join no longer shows you as Online.** Choosing Online or Away shows **Status: Connecting…** in the
  tray and tells the table only once voice has joined. Behind a firewall that blocks voice (UDP and port 7881) the join
  gives up after 25 seconds and you stay **Offline**. Only you are told, with a notice in the app and in the tray; the
  server and the table never hear of a failed attempt. Chat keeps working.
- **A network drop no longer leaves you "Online" with no voice.** A brief drop (a router restart, a switch from 5G to
  Wi-Fi) is rejoined by itself, as before. If voice cannot get back within 90 seconds you go **Offline**, with a short
  notice that disappears after 20 seconds. Go online again to rejoin.
- **Linux: the see-through square at the main window's top-left corner is gone.** It was the glow on magic loot icons: WebKitGTK drew each glowing icon's off-screen layer as a transparent square at the corner (showing a tiny copy of whatever was behind the window), and those glows also slowed the main window's first paint several times over. The glow is now a soft round halo drawn without a filter, and looks the same on every system.
- **Opening a DM Notes attachment from Recall** opens it in the window you are using (the Campaign pop-out, say), not
  in the other copy of the Campaign panel.
- **Linux and macOS:** no more "notification.is_permission_granted not allowed" error behind the scenes at every
  window load.

### Known limits

- **Memory has not yet been through a long campaign.** Each part is tested, and it has run on short sessions, but the
  whole of it (relations, threads, suggestions, visibility and the ranked package) has not been tested end to end over
  many sessions. A staged stress test with planted mistakes is planned for 0.8.3. If memory gets something wrong, edit
  or delete the entry in the glossary screen: your own entries are never changed by the AI.
- **Merging two entries** (one person known by two names, a disguise) is not possible yet; it is planned for 0.9.
- Usage counters are off unless the operator turns them on.
- Global shortcuts still do not work on Linux with Wayland; use the tray menu.

## [0.8.1] - 2026-12-08

Nobody is left connected after the game, and Recall opens what it finds. No protocol change: a 0.8.0 app works with
a 0.8.1 server and the other way round, but both need updating for the whole set.

### Added

- **Nobody left connected after the game.** If you walk away, the app takes you **Offline** after a warning with a
  minute to press **Stay connected** (a sound, a notification and the main window): 10 minutes of silence after a
  recording stops, 5 minutes alone, an hour of silence, 30 minutes automatically Away, and a "Still there?" after 2
  hours past a stop or 6 hours in all. None of these happen while a recording is open. 30 seconds after a recording
  stops a **Session over** banner offers **Hang Up**, which is also in the tray whenever you are in voice.
- **DM:** once a recording has stopped, **End Session** (the banner and the tray) hangs you up and gives everyone
  else a minute to press **Stay**; the tray has a **Recording** menu (start, pause, resume, stop) while you are in
  voice or a recording is open; a paused recording you are talking over offers **Resume recording**.
- **Forgotten recordings** pause after 30 minutes of silence, stop after 60 minutes paused, and never run past 12
  hours; the DM is told why.
- **Operators:** all of these times are `vtt-admin settings` (`table.*` and `recording.*`; 0 turns a rule off). Update
  the server and the apps for the whole set.
- A [hardware guide](docs/guides/HARDWARE.md) for hosting on a budget: what to buy or reuse, what to check first (the
  CPU needs AVX), and how long a session takes to write up.

### Changed

- The tray menu leaves out **Mute** while you are Offline, instead of showing it greyed.
- **DM:** a **Recall** button at the top of the Campaign screen, beside pop-out.
- **A forgotten microphone stays shut.** After 30 minutes or more of automatic Away, coming back no longer unmutes
  you. After the computer has slept 10 minutes or more, the app comes back Offline instead of rejoining voice.
- When a recording stops, the DM's sounds, scenes and character voice end, and a split table or private talk is
  brought back together.
- **Operators:** both installers now stop with a plain message on a CPU that is not x86-64. They used to accept ARM,
  which the server images never supported.
- **Recall opens the real thing.** Under each result, a link opens its source: **Open handout, page 4** (the handout's
  own window, its PDF at that page), **Open PDF in DM Notes, page 2**, **Open in DM Notes** (scrolled to the heading),
  **Open session at 1:14:02** (the session's transcript at that moment; the transcript tab still needs "Include dev
  builds") or **Open session** (a scribe's note or the DM brief). A PDF's result no longer shows the text around it:
  extracted text runs across a page's columns and reads badly, so read it in the PDF. Chat and imported lore have
  nothing of their own to open.
- **Operators:** the update indexes campaigns that hold a PDF once more, in the background, so their results know their
  page. Recall says it is still learning those campaigns until that is done, and keeps searching what it has. PDF page
  links need the server updated as well as the app.

### Known limits

- The end-of-session timers and banners are new and have not been through a real game night. If one gets in your way,
  your operator can turn it off (`vtt-admin settings`, 0). The 30-minute microphone rule and the 10-minute sleep rule
  are fixed.
- **End Session** has no undo.
- A 0.8.0 app gets no warnings or banners.
- Global shortcuts still do not work on Linux with Wayland; use the tray menu.

## [0.8.0] - 2026-12-06

A **MINOR** release on **protocol 6**: the whole stack moves together, because a 0.7 app cannot join a 0.8 server.
**Operators:** update the server first (`vtt-admin update`, or run the installer again; Compose installs switch to the
new database image and keep their data, and native installs add Ubuntu's `postgresql-<major>-pgvector`), then run
`vtt-admin updates sync` so the apps are offered. On first start every campaign is indexed once for Recall (embeddings
only, no AI reprocessing); on a CPU-only server that takes a while for a long history, so point `ai.recall.indexing` at
a faster machine if you have one. **Players:** update the app when it offers itself. **DMs:** Recall is yours only.

### Added

- **Recall** (DM only, desktop app): describe what you remember (_the trader with the cart_) and see the matching people,
  places and things, then the moments themselves, quoted with where they came from. It searches transcripts, notes, DM
  Notes, handouts and their PDFs, lore and table chat, and answers in under a second even on a server with no GPU.
  Moments that hold your words come first, highlighted and shown with their formatting; a few found by meaning alone
  (_trader_ finding _peddler_) follow under **Might be related**. Open it from the tray (**Recall…**) or **Ctrl+Shift+R**
  (not on Wayland yet: global shortcuts there are planned for a later 0.8.x). The window opens large (640 × 820), and
  every result is the full width of it. Whispers and private talk are never searched.
- **Campaign memory lives in the glossary**: what the sessions taught sits beside the DM's own terms, with a one-line
  summary, how often it was seen, and links between entries. The AI never changes the DM's own words.
- **Lore import, server side** (the screens come in 0.8.2): text or a narration recording can be stored for the coming
  import pipeline.
- **Operators**: `ai.recall.enabled` (on by default) and `ai.recall.indexing` (`local`, or `remote` with `.url` and
  `.model`): indexing may run on another machine, such as a gaming PC, while searching stays on the server. Indexing on
  the server's own CPU waits while anyone is in voice.

- **`vtt-admin digest test <email> [--sample]`** sends one weekly digest to that account now: its last 7 days of counts,
  or with `--sample` three made-up tables, so an operator can see the email and prove mail works. It needs `SMTP_URL`
  (it says so without it) and leaves the account's opt-in and weekly schedule untouched.

### Changed

- **Protocol 6.** A 0.7 app cannot join a 0.8 server; update the whole stack together.
- **The database image is now `vtt-chat-postgres`** (Postgres 18 on Alpine with pgvector). Compose installs switch with
  `vtt-admin update` and keep their data as it is; native installs add Ubuntu's `postgresql-<major>-pgvector`. On the
  first start every campaign is indexed once (embeddings only, no AI reprocessing).
- **Campaign exports are format version 2.** Version 1 files still import, their memory merged into the glossary.

- **The voice test is tucked away until you want it.** In **Settings → Audio**, the flask icon before **Voice tone** shows
  and hides the test; it starts hidden. Hiding it (or closing Settings) stops a recording or playback that is running.
- **Buttons no longer wrap on a narrow phone.** The Tables screen's actions are one row (**Find**, **Join code**,
  **Create**, each an icon over a short word), and a session's answers are one row (**Can make it**, **Late**, **Can't**).
- **Signing out a device is an icon in its card's corner** (Account → Devices, phone and desktop browser): a bin for
  another device (press twice: the second press, in red, signs it out) and a sign-out icon on this one.
- **Phone menu: Notifications sits under Account**, with the other things about you, rather than at the top of the second group.

### Known limits

- **Recall's global shortcut (Ctrl+Shift+R) does nothing on Wayland**, as with the other global shortcuts there; use the
  tray item **Recall…**. Support through the desktop's Global Shortcuts portal is planned for a later 0.8.x.
- **Recall finds what has been processed.** Mid-session it covers everything up to the last session plus tonight's chat
  and DM Notes; what is said tonight is findable once the session has been processed.
- **Recall's "Might be related" results are a guess by meaning**, at most five, below the ones that hold your words. How
  well that works needs more campaigns' data to judge.
- On some Linux Wayland desktops a small white square can flash at a window's top-left corner. It looks like a
  compositor glitch, not something the app draws, and it does not affect use.

A **PATCH** release on protocol 5, the DM's hand: a 0.7.x app and a 0.7.2 server mix freely, in either direction (what a
0.7.2 server adds is simply absent with an older app). **Players:** update the app (it offers itself once the server is
updated and has synced). **Operators:** update the server (`vtt-admin update`, or run the installer again), then run
`vtt-admin updates sync` so the apps are offered. Two new optional settings: `DIGEST_DAY` and `DIGEST_HOUR` (the weekly
email, which needs `SMTP_URL`), and `HELP_DIR` (set for you by the installers and the container image).

### Added

- **`/npc`: the DM speaks as a character.** `/npc Mother Tidewarden "The bell rings once more."` posts a line as that
  character, in the quoted serif style under the character's name; put a language first for its own typeface
  (`/npc Elvish Gribbit "Hail."`), or use `/npc do Gribbit "waves"` for an action. Only the DM has it, in the desktop app
  and on the phone. **Players never see who sent it**: the server leaves the DM's account out of the line, live, after a
  reconnect and in History; the DM sees a quiet "you". A character's line has its own avatar (a dashed disc with its
  initials) and sits on the left like anyone else's. The recording and the summaries hear the character.
- **The desktop app remembers the characters you speak as.** Type `/npc ` and the characters you have used at this table
  come up, most recent first; keep typing to narrow them, and Tab or Enter picks one, filling in the name, the language
  you last used for them and the opening quote. A small **X** beside a name (or Shift+Delete) forgets it. Kept on this
  computer, per table, up to 100 names; the phone keeps none.
- **The DM takes a player aside.** Double-click a player's portrait for a private talk: only the two of you hear each
  other, everyone sees a banner with how long it has run (the phone too), and it is never recorded. The DM **or the
  player** ends it, from the banner or with **Ctrl+Shift+E**. While it lasts the DM's **sound effects are off**: the
  drawer dims, the character voice goes back to normal, the server refuses new effects, and only the running scene
  carries on for the table.
- **Ask to mute.** A DM can ask a player with an open microphone to mute (right-click their portrait, **Ask to mute**).
  The player's app closes the microphone and says **who** asked, with a one-click **Unmute** (and a pop-up if the app is
  hidden). The DM sees "Pat is muted", or "Pat's app did not confirm" after five seconds. It is a request: the player
  can unmute at once, and the DM can never unmute anyone.
- **Activity on the other tables.** The table switcher shows a quiet count of what you missed at each table (chat and
  whispers) and a dot when a recording starts there, in the desktop app and on the phone, with one mark on the switcher
  button. A table's chat counts as read while it is on screen. Never a sound or a pop-up. **Settings → Notifications**
  (**Menu → Notifications** on the phone) chooses **All chat**, **Whispers to me** or **None**, per device.
- **A weekly email digest, opt-in.** If your operator has set up email, turn on **Weekly email**: once a week (Friday
  08:00 server time by default) you get counts of new chat, sessions recorded and summaries ready on your tables. Counts
  only, never any text, and no email when nothing is new. It is **off for everyone** until they turn it on.
- **Open a character's D&D Beyond sheet.** A small link icon at the top right of a character's hover card (desktop),
  rail card (phone) and details opens the linked sheet in your own browser, never inside the app. Anyone at the table
  can open anyone's linked sheet; there is no icon for a character with no linked sheet.
- **A handout card in the chat says who it was shared with**: two people for the whole party, a padlock for private.
  Both apps.
- **Help guides that match your server.** The **Install**, **Player**, **DM** and **Operator** guides are held by the
  server and drawn by each app, so a guide always matches the server you use (the old user guide is split into the
  Player and DM guides). **Web app:** **Help** in the menu, with Install, Player and DM a tab apart. **Desktop and web
  chat:** `/help` opens the guide for your role (a DM can switch to the player's page); the desktop keeps the last copy
  and shows it if the server cannot be reached. Each guide has a header that stays in view, with a **Contents** icon at
  its start: hover it with a mouse, or click or tap it, for the list of sections. Every screenshot was retaken from the
  0.7.2 screens.
- **The Operator guide has its own address, `/help/operator`**, with no link in the apps: `vtt-admin help` and the
  installers print it. The install guide is a help page too (`/help/install`, and the download page links to it), and
  the AppImage menu-entry script is served by your own server, so nothing in the guides fetches from GitHub.

### Changed

- **"Update needed" fills the window.** When the app and its server no longer match, the notice covers the whole window
  and cannot be dismissed: update, quit, or **Change server**, which signs you out and forgets the server so the sign-in
  screen asks for another.
- **Stop Effects sits at the foot of the sound drawer**, level with the Favourites and Recent boxes, leaving the sliders
  more room.
- **The guides say where things really are**: your status is the pill above the microphone; a campaign's sessions,
  characters, invites and join requests are in the **Campaign** book, not Settings; the DM's connection screen is
  **Settings → Players**. The Player and Operator guides no longer number their headings, so a saved link to an old
  numbered section (`#4-voice`) no longer finds its section.

### Fixed

- **One update notice, not two.** The "Update needed" screen and the quiet "Version X is available" strip no longer
  show together.
- **A handout shared again shows in the chat again**, as a fresh card at the bottom, once. Before, sharing a hidden
  handout a second time never brought its card back on the desktop.
- **`/help` was offered two or three times** in the desktop chat's command list; it is listed once.

### Security

- **Only the DM in a private talk may publish the soundboard track the table keeps hearing**; nobody else can use the
  exemption the running scene needs.
- **The desktop help download is bounded as it is read** (a size cap and a 30-second timeout, with a separate budget for
  the guide's pictures), and links in a guide open in your system browser, never inside the app.

### Known limits

- **Ctrl+Shift+E (end a private talk) does nothing on Wayland**, like the app's other global shortcuts; the banner's
  **End** button always works.
- **The weekly email needs outbound mail** (`SMTP_URL`); without it the switch is not offered.
- **The remembered `/npc` names are kept on each computer**, not on the server; the campaign's own list of characters
  waits for campaign memory (0.8.0).

## [0.7.1] - 2026-12-03

A **PATCH** release on protocol 5: a 0.7.0 app and a 0.7.1 server mix freely, in either direction. **Players:** update
the app (it offers itself once the server is updated and has synced). **Operators:** update the server
(`vtt-admin update`, or run the installer again), then run `vtt-admin updates sync` so the apps are offered. The table
list gains three fields that an older app ignores; a new app on a 0.7.0 server shows initials and no player count.

### Added

- **Giving out a handout (desktop).** The share button on a handout shows who has it by its icon and colour: nobody
  (the crossed-out eye), some players (amber), the whole party (green). The DM **left-clicks to share with the party**
  and **right-clicks to pick players**: tick a player to give it to them privately, tick again to take it back; **Hide
  handout** sits under the list. A player sees the button only on a handout shown to them privately, and left-click
  passes it to the whole party.
- **Pins, archive, tags and filters on handouts.** Pin and archive are yours alone (pinned ones sit on top and wear a
  small pin on their corner; Archived is a counted section that is hidden when empty, and a search still finds archived
  handouts). The DM adds `#tags` when editing; filters are Pinned, Hidden, Private and Party (players have no Hidden),
  plus any tag in use. Each handout now has three controls: Share, open in its own window, and a menu (Edit, Pin,
  Archive and, apart, Delete). Long names are cut short and never wrap.
- **Unread sessions in History (desktop and phone).** A session you have had open for 5 seconds counts as read. Every
  session has a dot in front of its title, filled when unread and hollow once read; press it to switch. A count shows
  on the History button and tab, and an icon at the top marks every session read. After the update every past session
  starts unread; one press clears them.
- **Search results name their session and open at the match**, on the tab they belong to, with the matched words
  marked. Results are drawn as Markdown in the same size as the tabs. Search covers the tales and notes only: the
  transcript is no longer searched.
- **One table card, everywhere you pick a table.** The switcher is now **Tables** (the top bar's info panel stays
  Campaign). Each table is a card with your role as a badge (crown for DM, person for player), the table's name (long
  ones are cut short), how many players sit at it, and the DM with their picture (initials without one). The next
  session sits joined underneath with your answer; **answering a session no longer chooses the table**, and the table
  you are at is highlighted, not ticked. Each answer button carries a badge with how many players gave it (`9+` above
  nine); once you have answered, the other two fade (they still work), and at a table you run they are disabled.
  Hovering the session shows its description, if it has one; on the phone an expander does the same. The sign-in
  chooser and the phone use the same card.
- **An "Update needed" screen replaces the version banner (desktop).** When your server moves to a new version (a
  protocol change), the app stops, finds the matching update by itself and installs it **only when you press Update
  now** (on a Linux `.deb` or `.rpm` it opens the download page). If the server is running a dev build, you are offered
  that dev build even if you never turned on "Include dev builds". It cannot help apps older than 0.7.1, which update
  by hand once.
- **The phone shows handout pins, tags and share state** (read-only), and the DM can **add a picture or map handout**
  from the phone (one picture; more can be added on the desktop).

### Changed

- **"DM" everywhere, never "GM" or "Game Master"**, in the apps and the docs.
- **Counts on the top bar are badges** on the button's top-right corner (`9+` above nine): unread sessions, items not
  claimed on your sheet, and effects playing.
- **The Sound Effects header:** its Soundboard button is fixed hard right, and the notice when you are not in voice is
  centred and reads "Effects Disabled. Connect to Voice". The transcript text now matches the other History tabs' size.
- **Ollama is now 0.40.19** in the Compose bundle and the remote AI bundle (was 0.40.17). The first load of a model after
  the update may be slow.

### Fixed

- **The History count catches up** with sessions read on another device: the phone page looks again when you return to
  it (and once a minute while in view), and the desktop app when its window is focused.
- **Opening the table switcher no longer pops a tooltip open** over its first button; tips show on hover only.
- **`npm run app` and `npm run dev` work on a fresh checkout** (developers): they now build the shared libraries first.

### Known limits

- Players can share a handout with the whole party only; sharing with one chosen player is not planned.
- The phone cannot share, pin or archive handouts yet (it shows them); do that on the desktop.
- The Windows and macOS right-click menu on the share button, and the phone's picture upload, have been tried on Linux and
  in tests only.

## [0.7.0] - 2026-12-02

A **MINOR** release: the wire protocol moves to **5** and the database engine to Postgres 18, so **a 0.6 app and
a 0.7 server do not mix: update the whole stack together.** **Players:** update the app (it offers itself once the
server is updated and has synced). **Operators:** take a backup, then update the server (`vtt-admin update`, or run
the installer again). The installer moves your database from Postgres 17 to 18 for you, checks the counts and keeps
the old volume; the stack is down for a few minutes while it does (Operator Guide, section 10). Then run
`vtt-admin updates sync` so the apps are offered.

### Added

- **Group changes are kept in the chat.** "Mira joined Cellar", "The table is together again" and the private-talk lines are now written by the server, so they stay after the app closes or you switch tables, for everyone (desktop and phone). They never count as unread chat. (The recording's timeline already notes group changes for the storyteller.)
- **Protocol 5.** The server now stores and serves the fields the next releases build on: unread chat and sessions,
  handout tags and per-person pins, the Game Master's mute request and aside timer, the weekly digest setting, and
  more. Most of these have no screen yet (see Known limits).
- **Create campaign is greyed out, with the reason, on a server where only the admin can create campaigns** (desktop
  app).
- **The Game Master's name beside each table** you play in, in the campaign switcher (desktop app).
- **History rows lead with the storyteller's title** for the session, with the date beside it (desktop app).
- **Create a table is greyed out, with the reason, on a server where only the admin can create them** (phone web app),
  and each table you play in shows its Game Master's name.
- **The Devices list tells devices apart**: the desktop app is called Desktop (not "Tray app"), and each device shows
  its kind, system and browser, such as "iPhone · iOS 18 · Safari 26". No network address is kept.
- **Favourites follow your account** to every device, instead of living on one machine per campaign. Pins you already
  had are kept: they are uploaded the first time.

### Changed

- **The Handouts list opens a handout in its own window** and keeps the list open (it no longer opens the large view over the table). The Transcript tab is a card like The Notes (desktop app).
- **Dev builds no longer build for Intel Macs** (releases still do): the Intel build is always the slowest, and it was holding up dev builds. The RPM was already release-only.
- **The Handouts list can edit picture and map handouts**, not only notes: title, caption, and adding, moving or
  removing pictures, as the large view already could (desktop app).
- **The handout window over the table has its title and pop-out button on one line**, with even padding (desktop app).
- **The private-talk strip now sits above the chat only**, so the people on the left do not move (desktop app).
- **Voice groups: a coloured SPLIT pill replaces the tag icon**, with the group's name on hover; rename has a tick and a
  remove button beside the name. Each group keeps its colour while others come and go. The "bring everyone back together" icon is a dashed REUNITE pill (desktop app).
- **The Storyteller box shows the chosen bard's one-line description inside it** (desktop app).
- **The Manage tab** (Game Master): the "Leave this campaign" card is gone (a Game Master cannot leave; the hand-over
  card now says so), Join requests come before Invite someone, and the Join requests heading sits inside its card.
- **The sound drawer** is called Sound Effects, shows its "effects are off" notice beside the title, gives Voice and
  Scene less room (so Favourites and Recent get more), and slides down when it opens. Screens that drop down from the
  top bar slide down too, and pop-out windows fade in; all of it is off if your system asks for less motion.
- **"Claimed"** is now the word for ticking an item as recorded on your character sheet (it was "added to my sheet").
  The Game Master's Remove button is greyed out, with the reason, on an item a player has claimed (the server now
  tells the Game Master that an item is locked, and nothing about who). It can lag a player's tick until the list is
  reopened; if you press it anyway, the reason appears right under that item.
- **Postgres 18 and Valkey 9.1.4** (were 17 and 8.1). Updating with `vtt-admin update` or the installer moves the
  database over for you: it is dumped from the old volume and restored into a new one, the counts are checked, and
  the old volume is kept. If you update by hand, run `./upgrade-postgres-18.sh --if-needed --no-start` between
  `docker compose pull` and `up` (see the Operator Guide, section 10). Valkey needs nothing.

### Fixed

- **Opening Handouts while Party inventory (or any other drop-down) is open no longer shuts it again** (desktop app).
- The Voice and Scene pickers in the Sound drawer no longer open their lists on hover while voice is not
  connected (they were dimmed, but still showed choices that could not work).
- Sound effects stop when the Game Master disconnects or switches tables. The server ends the scene and any loops
  when the Game Master's last connection to the table closes, and the app stops what it is playing when its
  connection drops.

### Known limits

- Several things this release's server stores have no screen yet; they arrive in 0.7.1 and 0.7.2: unread markers
  and the notification level, the weekly email digest, the Game Master's mute request, the aside timer and an end
  button for the player, handout tags, favourites hot slots, and the character-sheet link.
- Group lines written before this release were never stored, so only splits from now on appear in the history.

## [0.6.7] - 2026-12-02

The table's layout. The desktop app's screens now drop down inside the main window, the soundboard is a compact
drawer plus a small Soundboard window, the Campaign window gathers everything about a table in one place, and the
phone web app gets the same shape: a campaign-first menu, a full-page table switcher, and a Game Master Notes bar
with Contents and Attachments sheets. Handouts and notes can hold tables and checklists, and the text boxes
spell-check. A **PATCH** release: no protocol change, so 0.6.6 apps and servers work together. **Players:** update
the app. **Operators:** update the server (`vtt-admin update`) for the phone page and the rule that a DM cannot
remove an item already on a character sheet, then `vtt-admin updates sync`.

### Added

- **Join with an invite code and create a table from the phone web app**, not only from the desktop app.
- **Tables, checklists and strikethrough in handouts and Game Master notes** (desktop and phone). `| a | b |` tables
  and `- [ ]` task lists are drawn properly instead of showing as raw text. Numbered lists already worked. Schedule
  notes, campaign descriptions, session notes and tales stay simple on purpose.
- **Spell check in the text boxes.** Chat, handouts, notes, session notes and a request to join now underline
  misspelt words and offer suggestions on right-click, in your system's language. It uses the system's own checker
  (nothing is bundled and nothing is sent anywhere). On Linux it needs a dictionary installed, e.g.
  `hunspell-en-au`; the install guide has the package for Debian, Fedora and Arch.
- **A compact sound drawer and a Soundboard window for the DM.** The drawer above the chat is now always the same
  small panel: the **Voice** and **Scene** pickers on the left (hover for the choices, click the lit one to stop
  it) with the scene volume, and the **FX** on the right: a search box, the FX volume, then your **Favourites** and
  **Recent** (the last 20 played, remembered on this computer) as icon buttons. The old Voice, FX and Scenes
  on/off buttons and rows are gone. The sliders button opens a small **Soundboard window** with three tabs: **FX**
  (search and filters: Recent, Favourites, Combat, Creatures, Horror, Environment, Magic, Mood), **Scenes** and
  **My sounds**. In Scenes, open any scene to see its layers, and **duplicate** one (an included scene too) to make
  a custom version you can edit. Categories are worked out from the board and sound names.

### Changed

- **The phone menu follows the desktop app.** The campaign name at the top now opens a full-page **Tables**
  screen (your tables with their next session, find an open table, join with a code, create a table). The menu
  leads with the campaign itself: **Campaign**, **Characters** (players), **Invites & Requests** and **Notes**
  (the Game Master). Invites and join requests share one page.
- **Game Master notes on the phone have a bar that stays at the top.** **Contents** opens a list of the page's
  headings (tap one to jump), and the paperclip opens the attachments (tap to open, delete, or attach another),
  so neither is a long scroll away at the bottom of the page.
- **Voice and tone settings are now one data file.** The DM's character voices and the voice-tone presets are defined
  in `rust-livekit/voices.json` instead of being spread over code, and the panels read the list from the app. They
  sound exactly as before (checked sample for sample), and nothing about the settings changes.
- **Screens drop down instead of opening windows.** Handouts, Party inventory, Session history, Campaign and the
  Soundboard now drop down from their buttons inside the main window, like Settings, at about the size their windows
  had. A **pop-out button** at the top right of each opens it in its own window as before (Settings has none), and a
  handout opened from chat or the Handouts list shows large over the main window with the same button. **Settings,
  Appearance, "Always pop screens out"** brings back the old behaviour everywhere (kept on this device only).
- **Soundboard tidy-up.** In the drawer, Favourites and Recent are two small cards side by side (a name on top, up to
  two rows of buttons), and a long scene name is cut short with the full name as the tip. Every slider in the app is
  now a thick rounded track with a rounded-square thumb. In the Soundboard window, Scenes are cards: the eye (or
  the name) opens one to show its layers, the pencil edits your own, **duplicate** and delete sit at the bottom
  right of an open card, **New** opens a card of its own above the list, and Save now comes before Cancel.
- **Test a scene before you save it.** The scene form has a **Test** button that plays the scene as you have it
  drafted (loops together, random layers dropping in at random gaps) on **your own speakers only**: the table does
  not hear it, nothing is sent to the server and it is not recorded. Press it again to stop; saving or closing the
  form stops it too.
- **Effects are off while you are not in the voice channel.** The FX, scene and voice buttons dim and do nothing, and
  a note at the top of the drawer and the Soundboard window says why. Scenes, favourites and your own sounds can
  still be edited.
- **Stingers are now called FX** (the label only). The old cog popover is replaced by the Soundboard window.
- **A Campaign window.** The old GM notes window is now **Campaign**, a button after Session history that everyone
  has. Tabs: **General** (name, description, storyteller), **Characters** (players: your characters, and leave
  the campaign), **Sessions** (upcoming; past ones on request), and for the DM **Manage** (invites, join requests,
  players and handing over the DM role), **Notes** and **Glossary**. The Campaign and Sessions tabs are gone from
  Settings, **Appearance** is a tab of its own, and join requests now show as a dot on the Campaign button.
- **The campaign switcher.** Four buttons at its top right open one section at a time: **Invite** (the DM of the
  current campaign), **New**, **Find** (the open tables, moved from Settings) and **Code** (paste an invite code).
- **Party inventory, for the DM.** The **Taken** list is grouped by who holds each item (each player, then the
  party stash, then split coin), each group with a count and a fold button. **An item a player has added to their
  character sheet can no longer be removed by the DM** (the server refuses); anything unclaimed, or taken but not
  yet on a sheet, still can. Players' lists are unchanged.
- **The Campaign window is narrower.** The notes use the full width: a **book button** left of "Your notes" lists the
  headings on hover (click to jump), and attachments (the paperclip with a count) can be opened, added and removed
  at any time, not only in edit mode. A page of notes that has never had text now starts with the starter headings,
  and the first one is **Overview** (it was Notes). The campaign description sits in a light frame, a player's
  Characters tab has room before Leave campaign, and **scheduling a session takes notes** straight away.
- **Start recording asks you to connect.** While you are not in voice the record button is dimmed, and pressing it asks
  "Connect to Voice Channel?" (the same question as the mute button) instead of starting a recording nobody can hear.
- **Compatibility audio is hidden** in Settings, Audio unless "Include dev builds" is on (or you are already on it).
- **The Voice Groups window is gone.** Its two jobs were already on the left panel: dragging players between
  groups, and now **renaming or removing a group** from the tag button above it.
- **Switching campaign closes every open window**, and if you were in voice you join the new room **with your
  microphone muted**.
- **One themed dropdown everywhere.** Every dropdown in the desktop app and the phone page is now the same
  themed control (the app's colours, an optional icon and a quieter second line in the open list), instead of
  thirty separately styled copies. No behaviour change.

### Fixed

- **A DM could delete a loot item a player had already put on their character sheet.** The server now refuses it.
- **Closing a phone sheet no longer pops a tooltip** on the button that opened it.

### Known limits

- **The phone web app's new menu, table switcher and Notes bar are unit-tested but were not tried on a real phone
  before this release.** Tell us what feels wrong.
- **Anyone can open "Create a table" even when the server limits creation to its Admin.** They get a plain
  "not open to everyone" message after submitting. Greying the button out needs the server to say so; that is planned
  for 0.7.0.
- **Spell check relies on the system's dictionary.** On Linux install one (e.g. `hunspell-en-au`).

## [0.6.6] - 2026-11-27

The voice. The first real mini-session found the sound clean but flat and dull next to Discord, so this
release is about how you sound to everyone else: tone presets, a higher bitrate, and a **Test your voice**
button in Settings → Audio that records a few seconds and plays them back in each tone. It also fixes the
repeated devices in the Linux audio lists and stops a tale running far longer than what was said. A **PATCH**
release: no protocol change, so 0.6.5 apps and servers work together. **Players:** update the app (the voice
work is all in it). **Operators:** update the server (`vtt-admin update`) for the tale limit, then
`vtt-admin updates sync`.

### Added

- **Test your voice** (Settings → Audio). Record 5 or 10 seconds of yourself, then play the same recording back in each tone (Off, Natural, Warm, Broadcast) and compare, so the voice can be tuned by ear without a second person. The recording goes through your real microphone, volume, noise filter and auto-gain settings, so it is what the call would send (minus the network and the Opus encode). It is held in memory only: never saved, never sent, gone when you press Discard or close the app. Wear headphones.
- **Voice tone presets** (Settings → Audio → Voice tone): **Off**, **Natural** (the default), **Warm** and **Broadcast**. After the noise and echo cleaning, which take things away, the voice you send gets body, presence and a little air back, and a gentle compressor evens out loud and quiet words, so a good headset has something to reproduce. Its make-up gain fades in only on the voice, not the quiet between words, so the room is not lifted with it (an earlier build did, and was heard as extra reverb). It changes the voice others hear, and what is recorded for the session, and applies at once, even mid-call. It costs a few biquad filters per 10 ms block, far less than the echo canceller. Uses the app's own audio engine (not "Compatibility audio").

### Changed

- **Voice is sent at 64 kbps (mono Opus), up from the SDK's unset default.** The bitrate was never chosen before, and on good headsets the voice sounded flat and dull. 64 kbps is about what Discord sends by default; speech gains little above it. Recordings grow only slightly.
- **A tale is cut to its word limit.** The prompt always asked for "at most N words", but a model given a few seconds of talk could still write 200 and fill the space with invented events (seen on a ten-second test). The limit now follows the notes down to under 20 words (one or two sentences when almost nothing was said), and a tale that still runs more than 30% over is cut back to whole sentences. The bard may add small touches (a sound, a gesture, a turn of phrase) but not new events, characters, places, creatures, treasure, speeches or outcomes.
- **The Game Master's new-handout and new-loot forms are wider** (460px, up from 380px).

### Fixed

- **Linux: the microphone and speaker lists showed the same device many times, plus internal nodes** (`hw:`, `plughw:`, `surround51`, `iec958`, `dmix`, `null`, `lavrate` and more), all under one name like "HDA Intel PCH". The list now shows "System default", PipeWire or PulseAudio where present, and each card's own entry, and a choice is remembered by its real id. A choice saved by name before this still works.

### Known limits

- **The tone presets are tuned by ear on one person's headset.** Natural, Warm and Broadcast were chosen and retuned from one listener's notes; if one sounds wrong on yours, pick another or **Off**. They affect only the voice you send, and what is recorded for the session.
- **Test your voice shows what you send, not exactly what a friend hears.** It skips the Opus encode and the network, and it cannot judge echo (the microphone is closed while the recording plays).
- **A faint echo or "roominess" may remain** on some setups; the stacked noise filters and the room itself both play a part. Tell us what you hear.
- **The device list is filtered on Linux only.** Windows and macOS list real devices already and are unchanged. A saved choice made before 0.6.6 still works.
- **The Game Master's character voices are unchanged** and still want tuning.

## [0.6.5] - 2026-11-27

The Game Master's loot bench reaches the phone and web app, chat gets a language-picker `/say` and an
icon for `/do`, and the inventory is tabs instead of one long list. Multi-speaker sessions transcribe
their tracks concurrently instead of one at a time. The AI summary pipeline is markedly more reliable:
a long session's notes are cut to a recap that always fits the model's window, a stuck local call fails
in 45 minutes instead of grinding for an hour, a model's own abort is told apart from the server being
unreachable, and a retry now resumes from the chapter it actually reached instead of redoing the whole
recording. A **PATCH** release: no protocol change, so 0.6.4 apps and servers work together.
**Operators:** update the server (`vtt-admin update`; it adds a table the AI pipeline uses to cache a
chapter's notes between retries), then `vtt-admin updates sync`. **Players:** update the app.

### Added

- **Split coin from the chat card** (desktop). An unclaimed pile of coin in chat has the same "split the coin equally" button as the inventory, with the same list of players to share it among.
- **The Game Master's loot bench is now on the phone and web app too.** Tap Add on Party inventory for the same tools the desktop app has: roll individual or hoard treasure for a CR, search the SRD catalog, add a custom item or a pile of coin, give any of them straight to a player, then drop them all into the pool at once.

### Changed

- **Handouts are listed newest first** (desktop and phone), so the one just shown is at the top.
- **One `/say`, with a language picker.** Type `/say` and a list of languages opens; **Tab** or Enter picks one, and with no pick the line is Common. A language is never guessed from the first word, so `/say orc ahead!` is plain speech unless you picked Orc. The `/say-elvish` form still works.
- **`/take` and `/stash`.** `/take rope` takes an available item for yourself and `/stash rope` for the party (a list of what is available opens as you type); on their own they open the inventory on the **Available** tab (desktop and phone). `/loot` still just opens the inventory.
- **An action (`/do`) shows an icon instead of a `*`**, in both apps, and the icon is a best guess from the first word: `/do jumps the puddle` and `/do jump` show a jump, `/do nods` a greeting, `/do cast fireball` a wand, `/do shout` a megaphone, and anything it does not know shows a d20 (the skill icon). Singular, plural, -ing and -ed are the same word. It is only an easter egg: it never changes the text.
- **The inventory is tabs: New | Available | Mine | Party | All** (the Game Master's stay Available | Taken | All). New and All are grouped (New as Mine and Party stash, All as Available, Mine and Party stash), and only New has the tick-the-whole-group button. It opens where there is something to do: New if anything needs adding to your sheet, else Available, else Mine. The Game Master still opens on what is left to give out. (Desktop and phone; it is chosen once and does not jump while you tick items off.)
- **Panels are tidier.** Handouts, Party inventory and Session history each have the same compact heading, with less space around it. The history search looks like the handouts search and searches as you type. Buttons inside a handout or a session are icons without a border; filters, toggles and the sound drawer keep theirs.
- **The Game Master's new-handout and new-loot forms are behind an Add button** (desktop), at the right of the Handouts and Party inventory headings, instead of always open and taking up space. The form itself is unchanged.
- **Handouts are the same size in both apps.** After 0.6.4 the desktop's handout text was a little small and the phone's a little big; both now read at about 18px.
- **A multi-speaker session's tracks transcribe several at once instead of one after another**, so Whisper is no longer left waiting between tracks while the server slices the next clip. How many run at once depends on whether anyone is actually using the instance right now: it backs off to a conservative default (`ai.processing.active-concurrency`, 2 by default) the moment anyone is online, further clamped to 1 if the box's own CPU load is already high (`ai.processing.cpu-threshold-percent`, 70% by default) — and uses the whole box when nobody is around at all. Whisper itself still only ever answers one request at a time. Tables still process strictly one recording after another; only the work inside one recording's job runs concurrently.

### Fixed

- **A long session's summary no longer wastes hours.** On a real 66-minute session the step that writes the session tale failed three times with "the prompt is longer than the context length", an hour each, and the whole job spent 800,000 tokens. The notes are now cut to a **recap** that fits the window: the model is asked for only what a table would remember (key events and turning points, big wins and fumbles, reveals, consequential decisions, the memorable and funny moments, the names that matter) with a **hard word limit**; a model that writes too much is told once, and if it still does the text is clipped by code, so the call can no longer overflow. A model that aborts on a passage ("token repeat limit") is tried once more and then that passage is clipped. The shortened notes are made **once and shared** by the session tale, every character's tale and the brief (each used to shorten the same notes again: 23 to 36 model calls each), and a **retry reuses the stored notes** instead of taking them again. On the same real notes the replay took 11 model calls where 0.6.4 took about 40 for one summary.
- **The macOS desktop app no longer crashes the moment it asks for the microphone.** It was missing the usage-description string macOS requires before it will even show the permission prompt; without it, macOS terminates the app outright instead of asking.
- **A character's tale is shorter: one or two paragraphs, not a chapter's worth.** It shared a chapter's word cap, which read long, especially from a model with a flair for prose; it now has its own, smaller one (about 150 words at the default length, 100–200 across short/long).
- **The desktop campaign chooser now follows the server.** A campaign that was deleted or renamed elsewhere used to stay on the list (or keep its old name) until the app was restarted; the list is now re-read when the chooser appears and each time the window is used again.
- **A recording that falls back to the local model no longer silently grinds for hours and then fails anyway.** A real CPU-only run kept dying with "fetch failed" at almost exactly the one-hour mark — not a network fault, but a hardcoded 60-minute timeout on a call that genuinely couldn't finish in time. Local calls now keep their real failure detail (previously just "status 500") and get their own 45-minute timeout, separate from the 60-minute one a remote call may legitimately need; that timeout is a liveness check on one call, not a verdict on the whole job — a slow-but-working recording still finishes, however many hours it takes, and if one call does get stuck, only that attempt fails: the next retry resumes from the chapters already done, not from the start. A remote model that aborts on its own content ("token repeat limit") is now reported as that, distinct from the server being unreachable, instead of silently triggering a permanent fallback to local — it's retried once, then fails with a plain explanation if it keeps happening. An operator who would rather a job fail outright than ever run on local CPU can set a new `ai.fallback.max-local-minutes`; unset (the default), there is no limit. A retry now also resumes correctly mid-recording: a long, many-chapter session that dies partway through note-taking used to redo every already-finished chapter from scratch on each attempt; each chapter's notes are cached as soon as they're taken, so a retry only redoes the one that failed.

### Known limits

- A real local-only (CPU fallback) run of a long recording is not yet verified end to end; the fixes above were proven on the remote-GPU path, which has now completed cleanly on a real multi-hour session.
- Real mid-call progress-watching (streaming a generation's tokens to extend a slow-but-working call rather than waiting on a flat timeout) is not built; planned for 0.7.
- A remote Ollama server's own GPU/runtime stability under sustained load is outside this app's control. If summaries keep aborting with "token repeat limit" across every retry, see `docs/guides/OPERATOR-GUIDE.md` §11 ("Getting more out of Ollama") before assuming it is unfixable.

## [0.6.4] - 2026-11-25

A session's history reads as tabs, handouts and tales can set a line in an in-world language's own typeface, the phone
app can choose the storyteller and keep the Game Master's notes, and the operator gets `vtt-admin test`: one command
that proves the AI, voice and the way in from the internet all work, and says what to fix when they do not. A
**PATCH** release: no protocol change, so 0.6.3 apps and servers work together. **Operators:** update the server
(`vtt-admin update`; it adds one column to the jobs table), then `vtt-admin updates sync`, then try `vtt-admin test
full --external`. **Players:** update the app.

### Added

- **A past session reads as tabs: The Tale, The Heroes, The Story and The Notes.** One part at a time instead of the tale with everything folded under "More detail", in both apps. The Notes tab is the Game Master's alone (their brief, then the scribe's notes). The desktop app has a pop-out button beside the tabs that opens the session in a window of its own, on the tab you were reading, so a tale or the notes can sit beside the chat; opening the same session again brings that window forward.
- **Language spans in handouts, notes and tales.** A few words, or a whole inscription, can be set in an in-world language's font: write `[Khazad ul barak](lang:dwarvish)` in a handout, or a fenced block whose first line names the language (a fence opened with `elvish`). It is plain Markdown, so anywhere else it reads as an ordinary link or code block with every word intact. The storyteller may use it too, sparingly and only when the notes name the language. The reading switches turn it off like any other language font.
- **The phone app can pick the storyteller and keep the Game Master's notes.** For the Game Master: tap the table's name to choose who tells the tales (the storytellers your server offers, changed at once), and open **Game Master notes** from the menu to read the page with a list of its headings, edit it, and attach or open pictures and PDFs. The same one page and the same attachments as the desktop app's notes window; no player ever sees them. Nothing changes on the server: both use endpoints the desktop app already did.
- **`vtt-admin test`: is everything working?** `test ai` proves Whisper and the summary model each answer (what is configured, or `--local`, `--remote`, `--cloud`; **cloud AI is never called unless you add `--cloud`**, because that is a real, billable call), `test voice` proves LiveKit is up, accepts the server's keys and that a session can be recorded, `test reach` asks [check-host.net](https://check-host.net) (a free public service, only when you ask) whether the internet can reach the server on HTTP, HTTPS and the voice TCP port, and `test full [--external]` runs them together. Each says `ok`, `WARN` or `FAIL` and ends with whether everything looks good; the exit code is 1 only for a failure. `test reach` counts a 4xx answer (Cloudflare's bot-blocking 403) as reached, looks names up the way the rest of the internet does (public DNS first, so an internal-only answer is not mistaken for the real one), also **notices a website behind Cloudflare** and checks voice at the server's own address by itself (Cloudflare cannot carry voice), and **spots CGNAT** (it also asks your router for its internet address over UPnP or NAT-PMP, which proves it when the router answers), the shared address many home ISPs use that nothing can be forwarded through: it asks a STUN server what address the server appears as, checks that DNS points at it, and when nothing outside can get in it says CGNAT is likely, how to confirm it and that the fix is to ask the ISP to take the line off CGNAT (or host elsewhere). `test reach` **proves voice's UDP too**: LiveKit opens a UDP port only for a call, so the test parks a short-lived listener on a free port of the media range (on the host's network, even under Docker) and has check-host.net send UDP to it from several countries; a reply means the router forwards the range. One of the places asked is **near the server** (its own country, or the closest one check-host.net has; none exist in Australia or New Zealand, so Singapore or Indonesia). Messages are shorter.
- **`vtt-admin jobs list` and `status` name the models a job used.** A new **models** column says who heard the audio and who wrote the notes and the tale (`large-v3-turbo (remote), qwen3:8b (remote)`), with a note when a remote one could not be reached and the local one finished the job; `status` shows the **last tale**'s models. It is recorded even when the job fails. Jobs that ran before this show none. Adds one nullable column to the jobs table (migration 0046, applied by the update).
- **A livelier campaign chooser** (desktop). Each campaign is a card with its storyteller's badge, its name, a line from its description and a crown if you run it, instead of a plain button; and each visit shows a dry one-liner from a character who never existed (never the same one twice running).
- **A faint picture behind each ability score** in the character screens of both apps (a dumbbell for Strength, wind for Dexterity, a pulse for Constitution, a brain for Intelligence, a compass for Wisdom, a sparkle for Charisma).

### Changed

- **A handout reads larger.** The letter and journal face (Cormorant) is set bigger with more line spacing, in both apps; the reading switches still turn it off.
- **The history window opens larger, and the transcript is a tab.** The Game Master's transcript (with "Include dev builds" on) is a **Transcript** tab beside The Notes instead of a button below. The pop-out button is now the same expand icon as the handouts, and the history one loses its border.
- **No "post it again" on a loot card in chat** (desktop and phone): it lives on the inventory screen, where the Game Master manages loot.
- **`vtt-admin test reach --from gb,us`** asks from those countries first (a site that blocks the rest of the world; check-host.net has no places in Australia or New Zealand).
- **A player on dev builds is offered the dev installers.** The app opens the download page with `?dev=1` when "Include dev builds" is on, so a Linux `.deb` or `.rpm` (which cannot update itself) gets the dev version; the server keeps `dev/downloads.json` for it, and drops it once a release outranks the dev build. `vtt-admin updates sync` writes it.
- **`vtt-admin status` and `--tune` can read a remote model's real window even while it sits idle.** Ollama only reports a window for a model that is loaded, so for a `remote` model the worker now loads an idle one once (an empty request, kept in memory for 30 seconds), reads what the server serves, and keeps that reading for a day; the status line says how old it is. The status check also now grades a remote model by what the server serves: exactly what is configured is **ok** (it no longer warns that the model could do more), more than configured says to run `--tune`, and a window nobody has read yet says to set `ai.llm.context` to the server's `OLLAMA_CONTEXT_LENGTH` instead of offering a `--tune` that cannot work.
- **Better icons on the DM's sound deck and scenes.** The Coins sound no longer shows a door, the starter sound boards (Unease, Combat, Spells, Creatures, Undead and horrors, Hits and falls, Movement, Mood, Jingles, Taunts, Villain) each have an icon instead of the same sparkle, and four starter scenes (Pending doom, Boss: symphonic metal, Run away!, Infernal) no longer share the clapperboard.

### Fixed

- **`vtt-admin status` showed "context window: not checked yet" for ever, and `--tune` had nothing to apply.** The worker was checking and saving the model's real context window, but the status command dropped it when reading it back. Both now see the check (it still appears a minute or two after the worker starts, then every 15 minutes). Found on the 0.6.3 test server.

### Known limits

- `vtt-admin test reach` cannot prove anything about a server behind a Cloudflare Tunnel's web side beyond "Cloudflare answers"; voice always needs its own forwarded ports. The router lookup (UPnP and NAT-PMP) only helps when the router answers and, under Docker, when the server's gateway is the router.
- check-host.net has no places in Australia or New Zealand, so those servers are checked from Singapore or Indonesia, and `--from` can only name countries it covers.
- A search result's snippet shows a language span's Markdown as written.
- Read and unread marks on the session history, with a counter, are planned for 0.7.0 (they need the server).

## [0.6.3] - 2026-11-24

The apps look and read the same. Every chat language has its own typeface (a different feeling for each, from
Dwarvish's small capitals to Draconic's menace to Druidic's flow), Inter and Cinzel are the body and heading
fonts in both apps, and the desktop and phone now draw the same icons. Three reading switches turn the fancy
fonts down or off. Underneath, a long session's notes are condensed to fit the model's real window. A **PATCH**
release: no protocol change, so 0.6.2 apps and servers work together. **Operators:** update the server
(`vtt-admin update`), then `vtt-admin updates sync`. **Players:** update the app.

### Added

- **Every chat language has its own font.** `/say-dwarvish`, `/say-elvish`, `/say-orc` and the rest are now set in a typeface chosen to feel like the language (Elvish flowing and italic, Dwarvish in small capitals, Draconic angular and imposing, Undercommon strange but readable, Druidic flowing like the forest, Gnomish like an engineer's notes, Halfling small and lively), the same on the desktop and the phone. A language this app does not know (a newer server's) still shows, in a plain face. The fonts ship inside the app and the web page, nothing is fetched from the internet, and a file loads only the first time a line in that language is shown.
- **Reading switches** on each device: _Language-specific fonts_, _Decorative document fonts_ and _Force readable mode_ (everything in the normal font, the language name stays under each line). Desktop: Settings, Appearance. Phone: the Account page, under Reading. They apply at once and in every open window.
- **`ai.llm.context`, an operator setting for a summary model's real window.** Set alongside `OLLAMA_CONTEXT_LENGTH` (`vtt-admin settings set ai.llm.context <same number>`, or let `vtt-admin status --tune` do it for you) so the app condenses a long session's notes before they overflow the window Ollama actually serves, instead of risking silent truncation. Applies to `local` and `remote` alike — the worker sends it as `num_ctx` on every native Ollama call. See OPERATOR-GUIDE.md.
- **A log line when a summary call runs close to its configured window**, visible via `docker compose logs worker` (`vtt-admin jobs list` is a follow-up).
- **`vtt-admin status` has a new AI section** checking whether the configured context window matches reality: live-queried against Ollama for `local`/`remote`, a built-in table of real values for known Claude models. Assuming _more_ than the backend can actually serve fails the check (a real truncation risk); assuming _less_ (unused headroom) is a warning with a hint. `vtt-admin status --tune` applies whatever it finds.
- **A long session is condensed to fit the model's window.** The scribe's notes are shortened by a real token estimate (not a character count) against the window the model is actually served with, so a long session no longer risks silently overflowing it; for a remote model a configured window is honoured, and the local and fallback paths never trust a window they cannot really get. Chapter notes are also taken two at a time, with progress in the worker log (below).

### Changed

- **The body font is Inter and headings are Cinzel in both apps** (the phone web app had no heading font before); handouts are set in Cormorant Garamond. Tales and notes stay in the body font, since they are read at length.
- **One set of icons in both apps.** The phone web app now draws the same lucide icons as the desktop app, defined once (stat, sense and action icons look the same on both), instead of its own hand-copied set.
- **Chapter notes are taken two chapters at a time instead of all at once**, with a log line as each finishes — a single-GPU remote Ollama no longer has ten chapters queued on it simultaneously with no progress shown.
- **Claude's real per-model context window** (not one flat conservative number) now drives the condense decision directly, for every model the app recognises — with `ai.fallback.enabled` turned off (its default is on). With fallback on, a job might still land on the local model mid-way, so the real per-model number is clamped to the same local cap as before; turn fallback off to use it.
- **The apps carry only WOFF2 fonts.** Every browser and webview the app runs in reads WOFF2, so the redundant older copies are no longer shipped: the desktop app and the phone web page are about half a megabyte smaller each, and players download the same as before.

### Fixed

- **The compact handout window is wider and shorter** (480 by 260 instead of 420 by 340), so its title rarely truncates and a short text handout leaves less empty space below it.

### Known limits

- The near-full-window warning does not fire for the local backend (Ollama's native API does not report token usage back to the app); it does fire for Claude, OpenAI, and a remote OpenAI-compatible server.
- `vtt-admin status`'s AI check reads what the worker last found, not a live, on-demand query — it can be a few minutes stale, and shows nothing at all until the worker has checked at least once.
- `vtt-admin status --tune` only ever applies the _live-served_ number for `remote` (never the model's bare maximum — nothing confirms the remote server would actually serve that much); for `local` it may apply the model's maximum, which is a real VRAM/RAM and speed question for the operator to judge, not a truncation risk.
- The condensing decision sizes against the notes alone, not the full assembled prompt (instructions, campaign memory, cues); on a small configured window this leaves less headroom than the margin suggests.
- Campaign memory still reads a session's full, uncondensed notes rather than the condensed version other summaries use.
- **A long session has not been re-run end to end since the condensing change.** It is built and unit-tested, and the 2026-11-22 run (a 75-minute session) passed before it; if a long session still overflows a small window, that is a bug: set `ai.llm.context` to the model's real window (`vtt-admin status --tune`) and report it.
- **A small diagnostic file, `away-watch.log`,** is written in the desktop app's data folder (only when the screen locks or unlocks, or the idle check stops answering) while we chase a report that an automatic Away did not clear on one Linux desktop. It holds timestamps and a short reason, nothing else, and grows by a line per event.
- **A language this app does not know** (one a newer server adds) is shown in the normal font, with its name under the line.

## [0.6.2] - 2026-11-22

The storyteller comes alive: five voices that actually use their length and content settings, the
Chronicler's brief in place of the old GM summary, and campaign memory that lets a tale say "once again
the party crossed paths with Gary". Misheard names are corrected in transcripts, Claude and OpenAI are
optional cloud summary backends, and Whisper and Ollama can run on another machine such as a GPU gaming
PC. History opens on the tale first, and `vtt-admin`'s own output is easier to read. A **PATCH** release:
no protocol change, so 0.6.1 apps and servers work together. **Operators:** update the server
(`vtt-admin update`), then `vtt-admin updates sync`. **Players:** update the app.

### Added

- **Whisper (and Ollama) on another machine, ready-made.** `infra/compose/remote-ai/` is a Compose file for a gaming PC: the CUDA Whisper server (idle-stopping, so the GPU is free between sessions) and, optionally, Ollama, bound to the LAN address you choose. Point the server at it with `vtt-admin settings set ai.transcription.kind remote` and `ai.transcription.url`. A remote that is off or unreachable still falls back to the server's own CPU.
- **An extended demo session for the validation harness.** Session 4 of the demo campaign, "The Bell Under the Waves" (about 75 minutes, 8,000 spoken words), with a mid-session pause, five handouts, seven loot drops and bursts of typed chat, written to overflow a small model's window. The runner gains a `[handout: Title | text]` directive, and the report shows how full the summary model's window got and whether anything was cut.
- **Processing can wait while a table is recording.** `vtt-admin settings set ai.pause-while-recording true` makes the local Whisper and the summary model wait, between calls, while any table is recording, and carry on when the last recording stops. Off by default (it delays the tales); meant for a machine that is short of CPU. Processing and memory settings now appear in `settings show`.
- **Live voice and recording come first when the CPU is short.** The Compose file gives LiveKit, Egress and the backend a higher CPU priority than the worker, Whisper and Ollama. It costs nothing when idle and takes effect when a machine pulls the new Compose file.
- **A past session opens on its tale, with a title.** In both apps the History screen shows the tale first; the chapter and hero summaries fold under **More detail (6 chapters · 4 heroes)** (nothing is removed), and the line under a session reads "27 min · Tale ready · 6 chapters" instead of a list of kinds. The storyteller now opens each new tale with a short title in its own voice (for example "The Weeping Anchor"), shown as the tale's heading. The History list itself keeps the date as its title until 0.7.0, when the server can send the title with the list.
- **A cap on how many tables record at once.** `vtt-admin settings set recording.max-tables <n>` (default 2; 0 means no limit). A Game Master who starts a recording past the limit is told the server is already recording as many tables as its operator allows. Only a start is refused: a table already recording is never interrupted, and chat, voice and processing are unaffected. (Migration 0044.)
- **The campaign switcher shows each table's next session, with a quick answer.** In both apps, under every table you are in: the next upcoming session (its name and when: "Today, 7:30 pm", "Tomorrow", "Sat 7:30 pm") and three buttons, can make it, running late, can't, to answer without opening the table. It works for a table the app is not in, so you can reply to one you are not currently connected to. Nothing changes on the server: it uses the routes the schedule already had. On the desktop it needed one new, fixed-path command in the app (`table_api`), so a desktop app older than this build does not show it.
- **The phone web app marks a table you run with the crown icon** (as the desktop app does), instead of a "DM" label.
- **OpenAI for the summaries (opt-in), explicitly configured like Claude.** `vtt-admin settings set ai.llm.kind openai` with `OPENAI_API_KEY` in the Compose `.env` and a model you name in `ai.llm.model` (nothing is built in, because OpenAI's names and prices move). Optional `ai.llm.price-in` and `ai.llm.price-out` (US dollars per million tokens) give each job a cost in `vtt-admin jobs list`, which now has a "cloud AI" column for Claude and OpenAI. Same safeguards as Claude: only transcript text leaves the server, the apps and status page show the off-site notice, and with no key, no network or a refusal the job finishes on the local model. `remote` stays for Ollama and any other OpenAI-compatible server. Needs no new migration beyond Claude's.

- **Claude for the summaries (opt-in).** `vtt-admin settings set ai.llm.kind claude` (with `ANTHROPIC_API_KEY` in the Compose `.env`) has Claude write the notes, tales and the Game Master's brief instead of the local model; `ai.llm.model` picks the model (default `claude-sonnet-5-5`, about thirty cents for a five-hour session). Whisper is unchanged, so no audio leaves the server, only transcript text, and the apps and the status page show the off-site notice while it is on. With no key, no network, or a refusal from Claude, the job finishes on the local model. `vtt-admin jobs list` has a new column with each job's tokens and an estimated cost. Needs the update's new database column (applied by the server on start).

- **Campaign memory.** After each session one more step reads the scribe's notes and keeps a short list of the people, creatures, places, groups, quests and items the party has met, each with a one-line gist and what it is also called. The next sessions' tales and the Game Master's brief are shown the entries their notes mention, so the tale can say "once again the party crossed paths with Gary", and the brief can say which quests are still open. It is built only from what was said and typed at the table (never whispers or private audio), and only for the server's own use for now: there is no screen for it in the apps yet. The operator reads and fixes it with `vtt-admin memory show <campaign-id>` and `memory forget <campaign-id> <name>`, and can turn it off with `vtt-admin settings set ai.memory.enabled false` (it costs one more model call per session). It goes into a `.vttcampaign` export (older exports import fine, with an empty memory), a session's entries stay if the session is deleted, and a session processed again does not teach it twice. Needs the update's new database table (applied by the server on start).

### Changed

- **Updated services:** Valkey is pinned to **8.1.12**, a security release (CVE-2026-130822, a crash when `maxmemory-clients` is on, which this stack does not enable; the release also fixes many crashes and leaks), instead of the floating `8` tag. Ollama is **0.40.17**, LiveKit's server is **v1.13.11** (deadlock, goroutine-leak, crash and reconnect fixes since v1.13.5; the native installer too) and cloudflared is **2026.11.1**. The GPU Whisper build uses **whisper.cpp v1.9.5** instead of whatever `master` was when it was built. To get the Valkey fix, update (`vtt-admin update`) or run `docker compose pull`. Valkey 9.1 and Postgres 18 come with 0.7.0.
- **The scribe's notes are laid out under headings, and checked.** Events, Decisions, Combat, Non-player characters, Locations, Loot, Quests, Secrets and reveals, Character moments, and Memorable quotes (word for word, with who said them). The Game Master reads them under those headings in the session notes, and the tale and the Game Master's brief are written from them. A whole session's notes are a summary of events and actions, not a line-by-line retelling, kept to about 2,000 words (retuned down from 3,000 after a real session's notes ran long); a chaptered session shares that budget across its chapters instead of each one reaching it on its own. If a model's notes cannot be read (no headings, or nothing under them), the scribe is first asked to lay them out again, then to read that part of the transcript again, and after three readings the job fails and is retried later, rather than carry on with weaker notes. Sessions processed before this keep their old notes until reprocessed (`vtt-admin recording reprocess <id>`).

- **The storyteller's voice is now chosen by the campaign.** The five bards tell a session in their own way: the Tavern Bard (grandiose, as before), the Dry Historian (a measured record), the Tipsy Minstrel (an unreliable, chaotic narrator that may forget, bend or invent, and may let slip a secret from the Game Master's own notes, which choosing it accepts), the Wry Jester (pokes fun at the party's decisions) and the Bored Court Scribe (understates everything). Every other bard stays close to the facts, with a little invention in the telling, and never sees the Game Master's notes. A campaign whose storyteller the operator has switched off is told by the Tavern Bard. The tale's length ceiling follows `ai.tale.length` (250, 350 or 500 words; half of that for a part or a character), shorter when little happened, and `ai.tale.content` (`clean`, `default`, `graphic`) now shapes how violence and language are told.
- **The Game Master's brief is now the Chronicler's.** 150 to 250 words under fixed headings (Non-player characters, Open threads, Items, Locations, Hooks, Continuity warnings), written to help run the next session. It reads the start of the Game Master's own notes, to link open threads to what was planned and to flag where the session went against it. Loot is still listed exactly. The label in the apps is still "DM brief".

### Added

- **Misheard names are corrected in transcripts.** After Whisper has written a line, the campaign's own names put it right: the Game Master's approved glossary (with its aliases), characters, players, the Game Master's scene names, and handout and loot titles. A known wrong spelling (an alias) is replaced exactly; a capitalised near-miss of a long name ("Ravenshaid" for "Ravenshade", "Blackstone Kepe") is replaced too. Short names, lower-case words and ordinary words are left alone. It runs on the server's CPU for a few milliseconds a line, and it is on by default. It reaches transcripts of recordings processed after the update; `vtt-admin recording reprocess <id> --retranscribe` redoes an older one.
- **`ai.transcription.glossary`** (`vtt-admin settings set ai.transcription.glossary corrections|prompt|both|off`): `prompt` also hands Whisper the names as its starting prompt, `both` does both, `off` neither. The prompt is **off by default**: an earlier name prompt made accuracy worse, so it is there to try, and is kept only if it measures better on your own table.

### Fixed

- **A remote summary model no longer thinks aloud first.** Over the OpenAI-compatible API a reasoning model such as Qwen3 spent about fifteen times the answer's tokens thinking (297 tokens for a 30-token reply), and those tokens share the model's window with the prompt, so on a long session they cut the text. The worker now asks a `remote` model for no reasoning.
- **One table's sessions are now processed in the order they were recorded.** Before, a failed session's job went back to the queue with a delay and the table's _next_ session's job could be taken first, so session 3 could be summarised without what session 2 added to the campaign memory. A session's job now waits while an earlier session of the same table has a job that is queued, running or failed; a failed one holds the rest until `vtt-admin jobs retry` or `jobs release <id>` (the operator's explicit override: the later sessions go ahead without it). `jobs list` shows what a queued job is waiting for. Reprocessing the earliest session and the other kinds of job are never held back. (Migration 0045.)
- **One worker per database is now enforced.** A second worker stands by and takes over if the first stops, instead of working alongside it (several workers are a future stage, [Stage 17](ROADMAP.md); `ALLOW_MULTIPLE_WORKERS=1` skips the check, unsupported).
- **A long campaign name no longer breaks the desktop campaign switcher.** It wraps inside its row and the current-table tick keeps its place; the full name is in the tooltip. The phone picker wraps long names too.
- **`vtt-admin backup` and `vtt-admin restore` work again on a Compose install.** Since the container hardening of 0.5.2 the backup's uploaded-files step failed with `tar: can't open … Permission denied` for every upload and stopped before saving the configuration, so no backup since then was complete (the database dump was fine); a restore would have failed the same way at `chown`. The throwaway root containers that read and write the volumes now add back only the capabilities they need (`DAC_READ_SEARCH` to read; `CHOWN`, `DAC_OVERRIDE` and `FOWNER` to restore). **Take a fresh backup after updating**: an older backup folder has an incomplete or missing `media.tar.gz` and no `config/`.
- **`vtt-admin update` no longer ends with shell errors:** the update replaces the `vtt-admin` script while it is running, and bash then read the new file from the old position (`term_env: command not found`, `syntax error near unexpected token ;;`, then a help screen). The command now stops right after the update and exits with the installer's status. The update itself was never affected; the fix reaches you with the update after next, since the old script is what runs the update.

### Changed

- **`vtt-admin` output is easier to read:** on a terminal it now draws in colour, with ✔/▲/✖ marks, aligned tables with headings (accounts, campaigns, recordings, jobs, sign-ups) and settings grouped by area. **`vtt-admin status` shows more:** besides each service, what the instance is doing (sign-ups waiting, a live recording and its campaign, the AI job queue, the app version offered) and the machine's CPU, memory and disks as usage bars. A nearly full disk or a failed job is a warning; only a service that is down makes it exit 1, as before. Add `--plain` for plain text (piped output is plain on its own); scripts that read the old line formats need updating.
- **`vtt-admin help` is easier to read:** every command is listed in groups (accounts, campaigns, recordings, updates, this machine) and wrapped to the width of your terminal, so long descriptions no longer run off the edge or break mid-word. `vtt-admin <group>` (for example `vtt-admin campaign`) shows just that group, and a mistyped command shows its group's commands. A native install's help also lists the `systemctl`, `journalctl` and backup scripts that do the machine jobs. The terminal width reaches the help after the next server update.

### Fixed

- **Storyteller dropdown:** the chosen bard is now shown by highlighting its row (gold tint and edge, filled badge) instead of a tick that sat on top of its badge.

### Changed

- **Each handout opens in its own window.** Click a second handout and it opens alongside the first instead of replacing it, so a Game Master can keep a few open next to notes or an edit view. Its window is titled with the handout's own name, and a short text handout opens in a small window instead of the size a map, image or PDF needs.
- **An action line (`/do`) no longer says the character's name twice.** The avatar already shows who; the line's own text usually names them too ("Aelwen writes: …"), so the system no longer repeats it.
- **Per-player volume is set in Settings → Players only.** It no longer also appears in each person's hover card on the rail; nothing about the control itself changed.

### Known limits

- **A very long session (past about an hour) can still overflow the summary model's context window.** The scribe already works a stretch at a time, but the tale, the Chronicler's brief and campaign memory each still read the whole set of notes in one prompt. A token-aware, chunked version of these is designed but not yet built; see [QUALITY-VALIDATION.md](docs/architecture/QUALITY-VALIDATION.md#fitting-a-long-session-in-the-models-window).

## [0.6.1] - 2026-11-20

A fuller sound deck, the table's page and Invite on the phone, the first macOS build for Intel Macs, and tidier loot and PDFs. A **PATCH** release: no protocol change, so 0.6.0 apps and servers work together. **Operators:** update the server first (the storyteller picker asks it which storytellers you offer), then `vtt-admin updates sync`. **Players:** update the app.

### Added

- **Operator controls for the AI storyteller** (`vtt-admin settings`), stored now and used by the storyteller prompts in a later 0.6 release: `ai.tale.length` (`short` for a CPU-only server, `default`, `long` for a GPU or cloud model), `ai.tale.content` (`clean`, `default`, `graphic`) and `ai.storyteller.<name> on|off` for the Dry Historian, Tipsy Minstrel, Wry Jester and Bored Court Scribe. The Tavern Bard cannot be turned off and is the fallback: a campaign whose storyteller you turn off is told by it. The Settings → Campaign picker shows only the storytellers your server offers. The installer takes `--content clean|default|graphic` and asks on a fresh install with recording on. No protocol change (one new read-only route, `GET /api/campaigns/:id/storytellers`).
- **Six new sounds for dungeons, picked by Andy** (all public domain): rats, a metal scrape, water drips (three takes), a rockfall (two takes), a distant shriek and a chain gate. The Unease board's first eight buttons are the deck's defaults (chains, footsteps, rats, bats, rockfall, a distant shriek, a water drip, a metal scrape). The Dungeon, Cave and Dungeon halls scenes drop them in at random.
- **The phone web app has the table's page, Invite and Leave.** Tap the table's name for its page: everyone reads the name, the description and who tells the tales; the Game Master edits the name and description; a player can leave (the Game Master cannot, as on the desktop). The Game Master also has **Invite** in the menu: one link for the whole group with **Copy link**, **Copy invite message**, a **QR code** another phone can scan, and a button that stops every link in use. Changing the storyteller and handing over the DM role stay in the desktop app.
- **A macOS app for Intel Macs.** The release builds a second macOS installer on an Intel runner; the download page offers **Apple silicon** and **Intel** side by side (when the server has both), and each Mac is updated with its own build. (`CLIENT_URL_MACOS_INTEL` sets the Intel link by hand.) Not yet built on a real Intel Mac: the first dev build shows whether the Intel build compiles.
- **An old browser is told so, instead of showing a blank page.** If the browser cannot run the web app (it needs ES modules, `structuredClone`, `100dvh` and CSS `color-mix`: Chrome or Edge 111, Firefox 113, Safari 16.2 or newer), the join and phone pages show a notice over the natural 1 picture asking for a newer browser, with an "Open it anyway" link.

### Changed

- **The sound deck shows what is playing.** Each of the Voice, Stingers and Scenes buttons shows a count while something of that kind is sounding (a character voice, the stingers still playing, a running scene), whether or not its panel is open; the sound button in the top bar shows the total while the drawer is closed. A stinger counts until its clip ends (or until you stop it, for a loop).
- **PDFs and pictures open fitted, with a Fit button and drag to move.** A PDF page opens showing the whole page, a **Fit** button brings it back after zooming, and the viewer fills its window (no gap at the bottom); pictures work the same way (they used to fit by width only, so a tall picture needed scrolling).
- **A PDF handout on the phone shows its first page.** The picture is drawn on the phone (the reader loads only when a PDF is opened); tap it, or the button, to open the whole PDF in the phone's own viewer.
- **A wide or tall PDF page now scrolls**, and you can drag it to move around (handouts and GM notes); it stretched the window and cut off before. Zoomed pictures use the same drag.
- **The To confirm list is grouped** into **Mine** (what you took, were given or share) and **Party stash**, each with a count, in both apps, so copying to a character sheet goes in order. Each group has its own **Add all** icon at the right of its heading; the single Add all at the top is gone.
- **In session history the Scribe's notes button stays above the notes** when you open them (it used to jump below).
- **The sound deck holds at most 8 stingers and 8 scenes.** Once it is full the add buttons are greyed with a tip ("The deck holds 8: remove one first"); remove one to pick another. A deck saved with more keeps its first 8.
- **A scene you start from the picker that is not on the deck joins it with a dashed outline** while it plays and leaves when it stops; starting one closes the picker.
- **A new Unease board comes first** (chains, footsteps, creaks, a cave-in, bats, knocking, a thud, a groan) and a new deck starts with it: background noises to keep the table on edge. Most stingers now have an icon that suits them instead of a speaker.
- **The picker's scrollbar no longer covers the favourite buttons.**
- **Starter scenes are alive.** Twelve of them (Dungeon, Cave, Dungeon halls, Castle, Forest, Forest at night, Night, Harbour, Infernal, Tavern, Storm, Mountain) now drop in occasional sounds at random intervals on top of the bed: chains rattling, creaks, footsteps, a distant thud, bats, a splash, a wolf, a bell, thunder. The server's starter catalogue updates when the server does; scenes you made yourself are untouched.
- **The storytellers have new names and a badge each.** The Drunken Bard is **The Tipsy Minstrel** and the Sarcastic Bard is **The Wry Jester** ("bard" belongs to the Tavern Bard), and the picker has more room, with a round emblem beside each (stand-ins until there is portrait art). Your campaign's choice is kept.
- **Smaller loot buttons in both apps** (32 by 24 pixels: short and wide, sitting beside the item's heading), and the **Add all** and **Give** buttons are icons with a tooltip.
- **The desktop join switch says "Allow join"**, with the phone web app's wording.
- **Updated packages:** nodemailer 10.6, pdfjs-dist 6.5, jsdom 31 (TypeScript stays on 6 until its linter supports 7).

### Known limits

- **The tale length, content and storyteller settings are stored and shown, but the storyteller does not use them yet.** They take effect with the storyteller work in a later 0.6 release.
- **The macOS app for Intel Macs is new**; like the Apple silicon one it is not signed, so macOS asks you to allow it the first time ([installing the app](docs/guides/INSTALLING-THE-APP.md)).
- **Not yet tried against the real thing:** GM notes attachments with PDF preview in every setup.
- **Old browsers** (before Chrome or Edge 111, Firefox 113, Safari 16.2) are told to update; the desktop app needs no browser.

## [0.6.0] - 2026-11-20

The **protocol 4** release: loot re-drop and "added to my sheet", a better soundboard mix and per-person volume, GM notes and a glossary, richer character sheets on the rail, a storyteller for each campaign, and installing a server without a domain. A **MINOR** release with a wire change: **a 0.5 app cannot join a 0.6 server and the other way round**, so update the whole stack together. **Operators:** update the server first (`get.sh` or your usual update; the database gets two small migrations on start), then `vtt-admin updates sync` so players are offered 0.6. **Players:** update the app.

### Added

- **Re-drop loot.** The DM can post an item that is still on the table into the chat again; the card **moves** to the bottom (there is never a second card for one item). Only unclaimed loot can be re-dropped.
- **"Added to my sheet".** A player ticks each item they hold, the party stash and their share of split coin once it is on their real game sheet. The tick resets whenever the item moves, and the DM never sees it. It is a small round check box at the right of the item, on the inventory pages only (never on the chat cards); while an item is ticked its take, store and put-back buttons are greyed out until you untick it. Loot buttons are icons with a tooltip in both apps. Players get a **To confirm** filter (their default), and a count on the Loot icon in the desktop app and the Loot tab of the phone web app.
- **Quick mix on the sound panel.** The Stingers and Scenes rows each get a volume slider at the right, so a DM can keep the quiet scene and the louder stingers apart while running the board; moving one changes what is already playing (it used to apply to the next sound only). No change between app and server.
- **Settings → Players, for everyone.** The DM-only Quality tab is now **Players**: every player gets a volume slider per person (saved by account on this machine, so a quiet microphone is fixed once), with a reset button; the DM also keeps the link graphs there. The ceiling is **400%** (it was 200%), with the output soft-limited so a boosted voice does not clip. The hover-card slider is unchanged and shares the same value.
- **A storyteller for each campaign.** The Game Master picks one of five preset bards (the Tavern Bard by default; Dry Historian, Drunken, Sarcastic, Bored Court Scribe) in Settings → Campaign; everyone else can read who it is. The Drunken Bard says plainly what it means and needs a second click: it may let Game Master secrets slip into the tale. It is stored and shown now; the AI work will make it change how the tale is told.
- **Where a session is processed, shown to everyone.** The recording indicator's tooltip and the status page say whether the session is processed on the server's own network (a gaming PC on the operator's network counts as local) or off-site; an amber cloud icon appears beside the REC dot only when it is off-site.
- **GM notes and a glossary (Game Master only).** A notebook button in the top bar opens a window with your **notes** (one Markdown page per campaign, view and edit modes, a list of its headings on the right, picture and PDF attachments you can preview, links that open in your normal browser) and the campaign **glossary** (names, places, items and spells with their other spellings, and room for suggestions to approve). Both are refused to players by the server, and both go into a campaign's export. The operator can cap one attachment with `GM_NOTES_MAX_MB` (default 100).
- **The character sheet on the rail, more of it, and deleting.** Everyone at the table now sees a linked character's armour class, hit points and special senses (Darkvision, Blindsight, Tremorsense, Truesight, with their range) as small icon chips on the rail's hover card, with a **Details** button for a larger popup (classes with subclasses such as "Monk 5 (Way of the Open Hand) / Cleric 4 (Life Domain)", the six abilities, vitals, senses), in both apps. The character screens show the same. A character can now be **deleted** (from this campaign only; the next one takes over if it was the one being played), and adding one from a D&D Beyond link is **one step**: the sheet is read first, so a private or wrong link leaves nothing behind. Characters already linked pick up senses and subclasses at their next sync.
- **Install without a domain, or on another port.** `get.sh --http` serves plain HTTP (for a LAN or VPN, with an IP address or any name as the address; passwords are not encrypted, so only on a network you trust) and `--port 8443` serves on another port (a valid certificate there needs `--cloudflare-dns`). The server's own links and its voice address follow the scheme and port, an update keeps them, and the firewall and the port check use the chosen ports. A free DDNS name already worked as a domain.
- **A notice when the DM gives you something**, stored so a player who was away finds it next time.

### Changed

- **The Storyteller choice is a dropdown** in Settings → Campaign; each bard keeps its one-line description in the open list.
- **Loot buttons are icons with tooltips** in both apps, and loot chat cards no longer carry the "added to my sheet" tick.

### Fixed

- **My sounds upload works again in the desktop app.** The 0.5.4 app refused the upload because the command was missing from its allow-list. (0.5.4 apps keep the fault until they move to 0.6; there is no 0.5.5.)

### Known limits

- **The storyteller is stored and shown, not yet used:** the AI work that changes how a tale is told comes in 0.6.x patches.
- **GM notes and the bard picker are in the desktop app only**; the phone web app does not have them yet.
- **Senses and subclasses** read from D&D Beyond have been tried against recorded sheets only; a character picks them up at the next sync.
- **Plain HTTP installs (`--http`)** send passwords unencrypted: only for a network you trust. A valid certificate on another port needs `--cloudflare-dns`.
- **The macOS app is for Apple silicon only** (no Intel build).

## [0.5.4] - 2026-11-19

Cleaner character screens with D&D Beyond sync that now brings the portrait, your own sounds in the mixer, rules for who may delete a session, and new operator commands: delete a campaign, export and import one. A **PATCH** release: no protocol change, so 0.5.x apps and servers work together.

### Added

- **Export and import one campaign.** `vtt-admin campaign export <id> <file>` saves a campaign to a `.vttcampaign` file (a zip with a manifest; handout files are stored as they are) (members, characters, chat, handouts and their files, loot, schedule, and every session's transcript, notes and summaries) and `campaign import <file>` restores it, on the same server after a delete or on another. Text only: the audio stays with the server backup. An export stops and lists any session that has no transcript yet; `--accept-loss` carries on without them. `--as-new` imports a copy. Members are matched by email; anyone without an account here gets a passwordless one.
- **`DEV_MODE=1` also offers dev builds** to players who turned on "Include dev builds" (the same as `UPDATES_INCLUDE_DEV`).
- **Single sign-on on the web login.** When your server is set up for it (`OIDC_ISSUER` and friends), the browser sign-in now shows **Sign in with single sign-on**. It ends with a one-time code to type under "I have a sign-in code". (The button was missing; the server side already worked.) It sits under the sign-in-code link in the same quiet style.
- **Your own sounds, from the app.** In the sound drawer's cog, the new **My sounds** tab adds a clip from your computer (OGG, WAV, MP3 or FLAC, up to 5 MB), another take of a sound, a new name, or deletes it. An effect appears under Stingers by itself; ambience and music go into scenes. (Scenes could already be edited there.)
- **Characters on the phone web app.** The menu has **My characters**: add a character, edit one, choose who you play, add a picture, and link a D&D Beyond sheet or sync it, all on the existing routes.
- **Operators can delete a campaign, or a single session, for good.** `vtt-admin campaign list` and `campaign delete <id> --yes` remove a campaign with its sessions and audio (the worker deletes the files and the command waits for it), chat, handouts, loot and schedule; without `--yes` it only shows what would go. `vtt-admin recording delete <id>` removes one session the same way. A new daily sweeper also removes handout pictures and PDFs that no handout uses any more (what a deleted campaign leaves behind).
- **Switch character in one tap.** Both apps show your characters as a row of portraits at the top of the character screen; tap one to look at it, press **Activate** (after a confirmation that it changes your name and picture for everyone) to play it, or the plus to add another. Characters still belong to one campaign: to use the same sheet in two campaigns, add it in each.
- **Character numbers as tiles.** A linked character shows armour class, hit points and passive perception, then all six abilities on a single row (modifier large, score small), instead of two lines of text.

### Changed

- **A character screen with fewer words and more icons**, on the phone web app and the desktop app. A linked character has no text boxes at all, only the portrait, the tiles and icon buttons (play, sync, unlink). A hand-made one keeps its form behind the pencil.
- **Adding a character starts from D&D Beyond when the server has the sync on**: paste the sheet's link and the name, race, class, level and picture come from it. A button switches to filling it in by hand, which is the form you get when the sync is off. (A link that fails leaves a plain character called "New character" to fill in; a proper one-step add is planned for 0.6.0.)
- **A linked character's picture comes from D&D Beyond** and follows the sheet; the picture buttons are hidden while it is linked (the server refuses a change too). Unlink to choose your own. A hand-made character picks its picture the way your profile does: click the portrait.
- **A character linked to D&D Beyond keeps what the sheet says.** Name, race, class and level come from the sheet and are read-only in both apps (the server refuses an edit too), instead of being silently put back by the next sync. Your picture stays yours; unlink to edit them yourself.
- **The D&D Beyond box is always there** in the desktop app's character settings. When the server's operator has not turned the sync on it now says so and who to ask, instead of hiding.
- **The Game Master can no longer delete a session's audio.** Raw audio is the server operator's to manage (retention settings and `vtt-admin recording purge`). Any Game Master can still delete a **short test session** (under 30 minutes) from the History panel; it now removes its audio too. A longer session can be deleted only when the app has "Include dev builds" on **and** the operator has set `DEV_MODE=1` on the server; the server refuses otherwise. The "delete the audio only" choice is gone.

### Fixed

- **Loot rows fade out again when your system has animations turned off.** With "reduce motion" on (Windows: Show animations off), a given or taken item vanished at once and the gap closed a second later. The row now still dims out over about half a second; nothing moves.
- **One Back button everywhere in the web app.** Handouts and history already had the quiet filled button; the full-screen pages, My characters, Find another table, Join requests, the sign-in form and the download page had three other looks. They share one now.

- **A linked character's D&D Beyond portrait now imports.** D&D Beyond serves the original upload (often a megabyte or more) whatever size the address asks for, and our 256 KB limit skipped it silently, leaving the letter placeholder. The server now shrinks it to a 256-pixel square (new dependency `sharp`, prebuilt, no extra service) and tries again on the next sync if an import fails.

### Known limits

- A character linked to D&D Beyond shows armour class, hit points, passive perception and the six abilities. Classes with their subclasses, special senses (Darkvision and the like) and a larger detail popup come in 0.6.0, because they change what the server and app say to each other.
- A character's D&D Beyond link is added in a second step: if the link fails, you are left with a plain, editable "New character".
- Single sign-on ends in a code you type under "I have a sign-in code", and has not yet been tried against a real identity provider.
- A character cannot be deleted yet (0.6.0).

## [0.5.3] - 2026-11-18

Loot management and chat history, the phone web app's chat gets loot and handout cards, and session summaries say who got the loot. A **PATCH** release: no protocol change, so 0.5.x apps and servers work with each other. **Update the server first** (see Known limits). Operators: the server's database gets a small update on start. Players: update the app.

### Added

- **Handouts in the phone web chat.** A shared handout appears among the chat lines as a card (title, kind and the start of a note); tapping it opens the whole handout full screen, and Back returns to the chat. The Game Master has Show/Hide, Edit and Delete there as in the Handouts tab; deleting it removes its card from the chat.
- **Edit a handout note in the desktop app.** The Game Master can now change a note's title and text from the Handouts panel (before, only the web app could).
- **Loot cards in the phone web chat.** A loot drop now appears in the web chat among the lines, with who has it and the buttons that fit you (take, store, put back; the Game Master gets a Give list), the same as the desktop app. The cards come from the server's loot list, so they are there after a restart too.
- **Every shared link gets the dragon card.** Pasting the main page, the download page, sign-in or any other address of your server into social media or a chat app now shows the dragon image with a title and a short description (before, only invite links did). Invite links still show the campaign's name, its Game Master and the start of its description. Needs `PUBLIC_URL`, which the standard install sets from your domain.
- **Session summaries say who got the loot.** While a session is recorded, every loot drop, gift, grab, party-stash move, coin split and return is noted with who got what. The Game Master's brief lists all of it under Loot; the players' tale mentions only the notable treasure (magic items, and coin or valuables worth 100 gp or more). Operators: nothing to set; the server's database gets a small update on start.
- **Scroll up for older chat.** The desktop chat loads the last 50 messages; scrolling to the top loads the 50 before them, as far back as the server keeps (the phone web app already did this).
- **Footprint scripts for developers.** `scripts/test/` has scripts for Windows, Linux and macOS that measure an app's real memory and CPU (its whole process tree), each with a self-test, and the README now compares VTT Chat with Discord using them.

### Changed

- **Cleaner buttons on the phone web app.** On a handout, a session and a loot card, the buttons are now icons at the top right of the card (handouts: Show or Hide, Edit, Delete), and "in 11 days" sits on the date line.
- **The Game Master is counted in to a session they schedule** ("Can make it" is already chosen), and "Can't make it" is greyed out for the Game Master in both apps: to call a session off, cancel or reschedule it.
- **Desktop handouts:** the "open large" button sits beside Show/Hide.
- **Loot opens on Available.** The Game Master's filters are Available | Taken | All; a player's are All | Own | Party | Available. Something that was just given, taken or split fades out of the list instead of vanishing.
- **Players see only what is theirs to see in the loot list:** what is still available, the party stash, and their own items, never another player's. Chat still says who took what.
- **Any player can take from the party stash,** or put a stash item back on the table (before, only the player who stored it could).
- **Give is a menu.** The Game Master's Give button opens a list of the players (portrait, character name and player name) instead of unfolding a list in the row; on the phone it is one tap.
- **Loot cards in chat show their buttons without opening,** left of the arrow; the arrow only shows the description.
- **The update notice is one short line.** It says a new version is available and offers the update; the release notes are behind **More info**, where they used to fill the banner (and showed their formatting marks). The same in Settings → App.
- **Transcription uses every CPU core, at low priority.** Whisper's server used at most 4 threads, so on a bigger server the other cores sat idle; on an 8-core test VM transcription is now about a quarter faster. Voice and the app keep priority while it runs. Operators: nothing to do; `WHISPER_THREADS` in `.env` sets a lower number.
- **The bard explains a bent detail.** When the tale bends a detail, or something in the notes does not add up, the bard now gives it a reason that belongs in a world of magic (a dwarf who should have sunk "bobbed up, buoyed, he insisted, by sheer spite") instead of leaving it unexplained.

### Fixed

- **Session summaries on a local model keep the whole session.** On a long session the scribe's notes could ramble, lose track after the first part and make up the rest: the local model ran with its own sampling defaults, which push it away from repeating any word, names included. Notes and Game Master briefs are now written at a low temperature and the tales a little freer, with no such penalty, locally and on a remote LLM alike. On a 12-minute test session the default model now keeps 24–26 of 26 key facts (it was 9–11).
- **Scrolling up in chat no longer says "Couldn't load older messages".** The app refused its own request for older chat; it now asks, and says "Start of the conversation" when there is nothing older (desktop app).
- **Loot fades out of the list** when it is given, taken or split, instead of vanishing and then closing the gap.
- **Chat no longer disappears when the server restarts.** It was always saved, but the desktop app filled its chat from a short-lived buffer instead of the saved history. The loot and handout cards in chat come back too.

### Known limits

- **Update the server before the apps.** This release lets any player take or return a party-stash item. An updated app shows those buttons on every stash item, but a server still on 0.5.2 refuses them (the app says so, and nothing is lost). Older apps keep working with the updated server.
- After a server restart, a player's chat cannot rebuild the card of an item another player now holds (their loot list no longer has it); the Game Master's can.

## [0.5.2] - 2026-11-17

Session summaries become a story, records run much faster on a CPU-only server, the app's own audio engine becomes the default, and the server containers are locked down. A **PATCH** release: no protocol change, so 0.5.x apps and servers work with each other, with one exception: on an updated server a player's app from 0.5.1 or earlier shows an error if they press "Transcript" (the transcript is now for the Game Master only). Operators: update the server; on the default models it then downloads `small.en` (190 MB) and `qwen3.5:4b` (3.3 GB) in the background and needs about 4 GB of memory while it writes summaries. Players: update the app; on Windows, see Known limits.

### Added

- **Model downloads show on the status page and in `vtt-admin status`.** A new `local AI` line says whether the summary model and Whisper are ready, downloading (with a percentage), or why a download failed; the status page shows a "Summary model" row while it downloads, and marks it when a download failed or stalled.

### Changed

- **The app's own audio engine is now the default** (it was the "New audio engine (experimental)" switch). Everyone gets a volume for each person, a microphone volume with a live level, a microphone that is really released when muted, and echo cancellation that also covers character voices and sounds the app plays. It uses a little more CPU than before and no longer uses your device's own hardware echo filtering. If voice sounds wrong on your computer, turn on **Settings → Audio → Compatibility audio** and join voice again to go back to the old path; the app also falls back by itself for a call when it cannot open your sound card. If you had switched the experimental engine on and off again, you stay on compatibility audio until you turn it off.
- **Transcription on a CPU is two to three times faster**, and about three times faster again on old CPUs without AVX. With the `base` and `small` Whisper models (the CPU default), Whisper now works only on the part of each clip that holds sound, where it used to process 30 seconds for every line however short, and the Whisper image for CPUs without AVX uses a faster maths library (measured on a 2010 Xeon with a table-like track: from 19 times the audio's length to 1.7).
- **Summaries are now a story.** A session's summary used to read like minutes. Now a _scribe_ first writes down what happened, big and small (the failed rolls and bad ideas too), and a _bard_ tells it from those notes as a short heroic tale with dry wit: at most 350 words for the session, 200 for each part and for each hero's own tale. The bard may embellish how a thing happened, never what happened or who did it. The tale follows the people who mattered: someone who did little may get a passing mention or none. The Game Master's private summary is a short brief of key points to recall the session and prepare the next one: what mattered, where things stand, open threads, promises, and what to have ready. Summaries already written are not rewritten; `vtt-admin recording reprocess <id>` writes new ones.
- **Players read the tale; the transcript is now for the Game Master.** Players no longer see a session's word-for-word transcript, and their search covers the tales only. The Game Master still reads the tale and the private brief, can also open the **scribe's notes** (the plain list of what happened that the tales were told from, behind a button), and can still read and search the transcript in the desktop app after turning on Settings → App → Include dev builds. The phone app no longer shows a transcript. In a session's history the session's own tale now comes first, then its parts and each hero's tale. Older apps: a player on 0.5.1 or earlier who presses "Transcript" on an updated server sees an error instead.
- **Summaries of a long session take about a quarter of the model time.** The transcript is read once and every summary is written from the notes, where each summary used to read the whole transcript again.
- **New CPU defaults: Whisper `small.en` and the summary model `qwen3.5:4b`** (was `small` and `llama3.2:3b`). `small.en` is as fast and at least as accurate for English; `qwen3.5:4b` took the fullest notes and told the best tale of the models tried. Operators: a server on the defaults downloads both on its next update (190 MB and 3.3 GB) and the model needs about 4 GB of memory while it works; the old ones stay on disk until you remove them (`docker compose exec ollama ollama rm llama3.2:3b`). To keep the old ones, set `WHISPER_MODEL_FILE` and `OLLAMA_MODEL` in `.env`. **`small.en` is English only:** for another language set `WHISPER_MODEL_FILE=ggml-small-q5_1.bin`. The GPU defaults are unchanged. A second model can tell the tales (`OLLAMA_STORY_MODEL`); by default one model does both.
- **Recording and summaries are ready to start in seconds on a new install.** The four containers that ran once and exited (`media-init`, `recordings-init`, `models-init`, `ollama-pull`) are gone. The models now download in the background after everything is up: the Whisper container fetches its own, and the worker asks Ollama for the summary model. A recording made before they arrive waits for them. On update, the old one-shot containers are removed by themselves. If you have scripts that name them (for example `docker compose logs models-init`), use `vtt-admin logs whisper worker`.
- **The worker starts after the app server** (which prepares the database).
- **Updates clean up old server images.** `vtt-admin update` (and re-running the installer) now removes VTT Chat images from versions before the previous one, once the new version is up and healthy; a test server had collected 19 GB of them. The version you came from is kept so going back is quick. Only VTT Chat's own images are touched. Pass `--keep-images` to skip it.

### Fixed

- **Windows: opening Handouts, Loot, History or Settings no longer freezes the app.** The window never appeared, and after that the app stopped answering (chat would not send) until it was restarted. Linux and macOS were not affected.

- **Phone app: the handout list shows a note's words**, where it used to show its Markdown marks (`> *…*`).

### Security

- **Containers run with fewer privileges.** Every server container now drops all Linux capabilities except the few it needs and cannot gain privileges; a bug in one service has less to work with. Nothing to set.
- **Browsers are told to use HTTPS only** (HSTS, 30 days, this hostname only), once the installer has seen your domain answer with a valid certificate. Not on `localhost` or behind a Cloudflare Tunnel. To turn it off, see the operator guide's security checklist.
- **Whisper, Ollama and cloudflared run at fixed, tested versions** instead of whatever was newest on the day of an update. Operators: set `WHISPER_IMAGE`, `OLLAMA_VERSION` or `CLOUDFLARED_VERSION` in `.env` to choose your own.

### Known limits

- **The Windows popup fix has not been run on Windows yet.** It is the fix Tauri documents for this freeze and it builds for Windows, but nobody has opened the popups on Windows since. If Handouts, Loot, History or Settings still freeze the app, restart it and tell us.
- **The new default audio engine has been used by ear on Linux and Windows only.** Bluetooth and USB headsets, latency, CPU use and hour-long sessions are not measured, and the automatic fall-back to compatibility audio has never been triggered for real. If voice sounds wrong, turn on Settings → Audio → Compatibility audio.
- **The summary models still invent small details**, more so on a very short recording. The scribe's notes are the record; the tale and the brief are written from them.
- **The CPU defaults have been run on short test recordings only.** A full-length session through `small.en` and `qwen3.5:4b` on a CPU-only server is untested, as is a transcript long enough to be read in several pieces.
- **A Game Master's search can be crowded by summaries**: when many sessions mention the same words, summary results can push transcript results off the list.

## [0.5.1] - 2026-11-16

Transcription fixed on Docker installs, a much quieter idle server, and the starter sounds on by default. A **PATCH** release: no protocol change, so 0.5.0 apps and servers work with it. Operators: update the server (it needs Docker Engine 25 or newer), then reprocess any recording that ended as "failed".

### Added

- **The status page shows the server's version** (and its protocol), so you can tell at a glance which release a server is running.

### Changed

- **An idle server uses much less CPU.** About half of the 13 to 15% a quiet server used was Docker running the containers' health checks (43 commands a minute); on the test server the containers fell from 27% of a core to 6%. They now run every 2 seconds only while a container starts, and once a minute after that, with cheaper commands. Operators: this needs **Docker Engine 25 or newer** (`docker version`); the installer and `vtt-admin update` check and tell you before changing anything. If the Docker daemon itself still looks busy, look at monitoring agents that list Docker images on a short interval, and at old images left by updates (`docker image prune -a`).
- **The starter sounds are on by default**, rebuilt from listened-to sources (Freesound, Kenney and OpenGameArt; credits in `backend/assets/sounds/SOURCES.md`). 23 quiet scenes: Tavern (with a fireplace), Dungeon, Dungeon halls, Forest, Forest night, Night crickets, Rain, Market, Storm, Campfire, Fireplace, Harbour, Cave (with dripping water), Castle hall, Mountain, Infernal, and battle moods (Battle, Epic battle, Pending doom, Boss: fire dragon, Boss: symphonic metal, War drums, Run away!). About 90 stingers in eleven boards: Combat (including Critical hit and Critical fail), Spells (fireball, ice, lightning, flash bang), Creatures (bats, spiders, insects), Undead and horrors, Doors, traps and loot, Hits and falls, Movement, Mood, Jingles, Taunts and Villain lines. `STARTER_SOUNDS=0` turns them off.
- **Some starter sounds are CC BY 3.0, not CC0**: the Fantasy and Horror sound libraries by Little Robot Sound Factory (www.littlerobotsoundfactory.com), and a few single clips (Big Explosion, the devil voice lines, Ice and Electricity spells, Spider Chattering, Spooky Sound Effects). They are credited in `SOURCES.md`, and the credit must stay with the pack. Share-alike (CC BY-SA) and GPL sounds are not used.
- **A fresh sound deck** starts with the first stinger of each board rather than the first six.

### Fixed

- **Transcription works again on a Docker install.** Since 0.4.3, recordings sent to Whisper over the network (every Docker install, and any remote Whisper) failed with "Invalid request" and ended as "failed": the audio file was left out of the request. Recordings made in that time still have their audio (unless a purge rule removed it); run `vtt-admin recording reprocess <id>` for each after updating.
- **Deleting raw audio works on a Docker install.** The worker could not delete recorded audio (the age rule, the low-disk rule, `vtt-admin recording purge` and the DM's "delete the audio" all failed with "permission denied"), because the files belong to the recorder's user. The worker now runs as that user. Transcripts and summaries were never affected.

## [0.5.0] - 2026-11-16

Email that works, easy group invites, and a faster sound deck. This is a **MINOR** release: the server and the apps must both be on 0.5 (protocol 3).

### Added

- **Sign-in and password-reset emails**, in HTML with the dragon-and-d20 banner. The email has one button that opens the web app. Sign-in links last 15 minutes and reset links 60; each works once. Nothing in the email is a code to copy.
- **Two new web pages** for those links (`/email-signin`, `/reset-password`), and **Email me a sign-in link** and **Forgot password?** on the sign-in form (shown only when the server can send mail).
- **Campaign name and description.** A DM can rename the campaign and write a markdown description (up to 4,000 characters) in Settings, then Campaign. Everyone in the campaign sees it there, and a rename reaches connected players straight away.
- **A better invite page.** It now shows the campaign's name, who runs it, how many players are in, and the description, above the sign-in or create-account form. Invite links also **preview in chat apps** (Discord, WhatsApp, Messenger) with the dragon banner, the campaign name, the DM and the first line of the description.
- **Copy invite message** in Settings, then Campaign: a ready-to-paste line plus the link.
- **An "add to home screen" hint** in the phone web app, shown only in a phone or tablet browser tab and closable for good.
- **Reset invite links.** The DM can stop every invite link still in use. People already in the campaign stay in.
- **Scenes are icon buttons** on the DM's sound deck, with the name on hover, like stingers. The **plus** opens a popup to find a scene, start it, show or hide it on the deck, or make a new one (it appears on the deck straight away). Right-click a scene to hide it.
- **Hold a stinger to keep it playing.** A click still plays it once; holding the button loops it until you let go. Letting go stops only that sound, so a running scene is not touched.
- **A shared catalogue of starter sounds** (groundwork). Sounds, stingers and scenes can now belong to the server rather than a DM: every DM can use them and none can edit or delete them. The first small pack (ten scenes and a few stings, all CC0 and credited in `backend/assets/sounds/SOURCES.md`) is included but **off by default**; the full pack arrives in 0.5.1. Operators can try it with `STARTER_SOUNDS=1`.

### Changed

- **"Allow join" is now Public / Private.** Public tables can be found by other players and take join requests; Private ones are hidden. Invite links work for both.
- **`SMTP_URL` now needs `PUBLIC_URL`** (the address the emailed links open). The server refuses to start with one and not the other.
- **Protocol 3 (wire change).** This adds the campaign description, `PATCH /api/campaigns/:id` for names and descriptions, `DELETE /api/campaigns/:id/invites` and the `campaign.updated` event, so a server on this protocol needs a matching app (MINOR bump when released).
- **Tab titles** are one word then the app name (Login, Join, Download, Account, Chat, Status).
- **The microphone meter** sits to the left of the mute button, twice as wide as before and as tall as the button.

### Fixed

- **The Include dev builds switch** in Settings, then App, did nothing: the app was not allowed to read or save the choice.
- **A `.deb` or `.rpm` install** cannot update itself, so the update button now reads **Download update** and opens the server's download page, instead of failing.
- **The "Try again" button** on the expired connect link is now full width, like Open VTT Chat.

### Known limits

- **Update the apps first.** A 0.4.x app is refused by a 0.5 server (protocol 3) until it is updated; on a `.deb` or `.rpm` that means installing the new package from the server's download page.
- Nobody has listened to the starter pack yet, so its clip choice and levels may change in 0.5.1.
- The description is visible to anyone who has an invite link, so keep secrets out of it.
- A link preview already cached by a chat app does not change until the app fetches it again.
- Emailed links have only been tested against a fake mail server and in a browser against a local server, not yet against the real relay.

## [0.4.5] - 2026-11-15

Mostly the desktop app's look and feel, tidied after using 0.4.3 on a real server, plus the phone's on-screen keyboard.
(`v0.4.4` was tagged on the way, but its release build stopped because the version files and this section were not ready,
so no 0.4.4 app was ever published. Its server images exist; everything in it is here. The GitHub page for `v0.4.4`
showed the 0.4.0 notes, which are kept in full under 0.4.0 below.)

### Added

- **Slim, themed scrollbars** in every desktop window, in the app's colours (the system's wide grey ones are gone).
- **Tab arrows in Settings.** When the tabs do not all fit the panel, a `<` or `>` appears at the end that has more.

### Changed

- **A tidier top bar.** **Session history** is back on the bar (last, just before the cog). The menu button is a **Settings cog**
  again and drops the Settings panel down; a dot shows when join requests are waiting. The DM's connection quality is a
  **Quality** tab in Settings. **Quit** is gone from the window: the app is meant to run all the time, so quit from the tray icon.
- **A balanced bottom bar.** Your status pill (ONLINE green, AWAY amber, OFFLINE grey) sits above the mute button and level
  meter, under the avatar rail; the message box fills the rest with an even gap and is two lines tall. The recording timer is a
  red dot and the time, with no "REC" word.
- **One delete button per recorded session** in the history (DM only, top right of the card). It opens a small panel saying what
  each choice removes: **the audio only** (frees disk space; the text stays) or **the whole session**. Both ask once more.
- **Roomier windows.** Handouts, Session history and Party inventory have padding around their content (dashed outlines are no
  longer cut off, and the scrollbar sits beside the content); Handouts and Party inventory open larger; the Settings window opens
  taller. Windows are never taller than 90% of the screen.
- **Settings drop-down** is wider, stops short of the message box, and has tighter tabs.

### Fixed

- **Settings looked misaligned and had a dashed outline.** The Settings cards shared a name with the chat's loot and handout
  cards, so they picked up its dashed border and centred rows; the rows now line up (label left, control right). The extra gap
  above a tab's first title is gone.
- **Dropdowns, switches and sliders follow the theme** (violet surfaces and accent, light and dark) instead of Radix's grey.
- **Phone: the on-screen keyboard.** While you type in a note, a scheduled session or the chat, the tab bar steps aside, so the
  keyboard leaves more of the form visible (a desktop browser keeps its tabs). The text fields also tell the phone they are not
  sign-in fields, which should stop the "Passwords / verification code" bar above the keyboard.

### Changed (operators)

- The server's own version (`/api/version`, also when run natively) now matches the app and the release: every package is stamped
  with the release version, and the release build refuses a tag that disagrees with any of them.

### Known limits

- The phone keyboard fix was checked in an emulated touch browser, not on an iPhone: if the Passwords bar still appears, say so.
- On Linux the tray prints a harmless `libayatana-appindicator is deprecated` warning in a terminal; it goes away when Tauri's
  tray library moves to the newer one.

## [0.4.3] - 2026-11-14

Found by running 0.4.2 on a real server with a real recording.

### Added

- **Party inventory in the web chat.** A new **Loot** tab shows what the DM has dropped and who has it, live. Players can take an item, store it for the party or put it back; the DM can give an item to a player. The same rules as the desktop app's party inventory (now shared code).
- **A tidier top bar in the desktop app.** Session history, the DM's connection quality, Settings and a new **Quit** moved behind a menu (burger) button, and the recording timer is just a red dot and the time (no "REC" word; the dot is hollow when paused), leaving room for the tools. Your status is now a colour-coded **pill above the microphone button** (ONLINE green, AWAY amber, OFFLINE grey); click it to change it. The separate connection-quality button on the rail is gone (it is in the menu), and a long campaign name is cut short with an ellipsis instead of wrapping.
- **Operators: `--records-compat`** runs the local AI on a CPU without AVX, with the Whisper built for it (very slow; for trying things out).

- **Operators: the installer adds you to the `docker` group** (so `docker` and `vtt-admin` work without `sudo` after your next login), sets `.env` readable by that group, and installs Docker from Docker's own apt repository (the current deb822 format), so Docker updates with `sudo apt-get update && sudo apt-get upgrade`. Nothing upgrades Docker by itself: a Docker restart would drop a live session.

- **Operators: the installer installs and configures the firewall** (`ufw`) unless you pass `--skip-firewall`: SSH first (the port `sshd` is actually on), then the website and voice ports, and LiveKit's internal port for Docker's networks. It is switched on if it was off (Ubuntu ships it installed but off). Ports that Docker publishes (80 and 443) bypass ufw by Docker's design.

### Fixed

- **Session summaries in the web chat's History now show as formatted text** (headings, bold, lists) instead of raw Markdown symbols.
- **Slow servers no longer fail transcription and summaries with "fetch failed".** Requests to Whisper and the LLM gave up after five minutes without an answer, which a CPU-only server easily exceeds (the job failed and retried); they now wait up to an hour.
- **Short or test recordings get a short summary** instead of a full template of empty sections ("no key decisions were made").
- `vtt-admin` uses `sudo` when the settings file is not readable by your user (it said "permission denied"), and `--cloudflare-dns` also switches an existing install to the DNS-challenge certificate.

## [0.4.2] - 2026-11-14

Found by installing 0.4.1 on a real home server: an old CPU, a line that blocks ports 80 and 443, and a minimal Ubuntu.

### Added

- **Operators: certificates through Cloudflare's DNS challenge** (`--cloudflare-dns`, a Cloudflare API token): real HTTPS, even inside your network or behind a Cloudflare Tunnel, with no inbound 80/443. Adds a `vtt-chat-caddy` image (Caddy with the Cloudflare DNS module).
- **Operators: a Whisper for CPUs without AVX** (`compose.compat.yml`, image `vtt-chat-whisper-compat`), so the container no longer dies with an illegal instruction on an old server. It is very slow (about 5.5 times the audio's length on a 2010 Xeon); the gaming PC is still the way to transcribe.
- **Operators: a Cloudflare Tunnel option for the website** (`--behind-tunnel`, an optional `cloudflared` service), for connections that block inbound 80/443: Caddy serves plain HTTP and the tunnel brings the traffic in; voice still goes direct.
- **Operators: recording without local AI** (`--records-remote`, Compose profile `records-remote`): Egress and the worker run on the server while Whisper and the LLM run on another machine. The installer chooses it automatically on a CPU without AVX, which the local AI needs.
- **The installer** works on a minimal Ubuntu (it installs `curl`-adjacent tools such as `tar`, `openssl`, `gnupg` and `nano` when missing), runs apt quietly with a log in `/var/log/vtt-install.log`, stops early and names what holds a needed port, falls back to the distribution's Docker on a release newer than Docker's own repository, and has `--no-admin`.

### Known limits

- The Whisper for CPUs without AVX is very slow (about 5.5 times the audio's length on a 2010 Xeon); use a GPU or modern PC for transcription.
- Cloudflare DNS-challenge certificates and the tunnel options are tested up to the configuration and the image builds, not yet against a live Cloudflare account.

## [0.4.1] - 2026-11-14

The first patch of 0.4. **0.4.0 was tagged but never built:** its server image failed to build (the web chat's new private-talk strip used an icon library the web package does not declare, which only the container build noticed), so no 0.4.0 images or installers were published. 0.4.1 is the same release with that fixed; everything below under 0.4.0 applies to it.

### Fixed

- The server image builds again. CI now builds the backend and worker images on every push so this cannot reach a tag again.

## [0.4.0] - 2026-11-14 (never published; see 0.4.1)

### Added

- **The DM can talk to one player privately.** Double-click a player's portrait in the desktop app (again to end it, or press End on the banner): only the DM and that player hear each other, the rest of the table cannot hear either of them, and the DM cannot hear the table, so there are no distractions. Chat still works. Everyone sees a banner saying what is happening (in the desktop app and the web chat), the two avatars show a lock, and the talk ends by itself if either person goes offline or drops out of voice. It is **never recorded**: the two people's audio is not captured while it lasts, and the timeline only notes that it happened. Adds a DM-only `party.aside` frame and an `aside` field on `party.state` (additive), and migration 0033.
- **Everyone sees when people are moved in or out of a group.** A line in the chat ("Mira joined Cellar", "The table is together again") in both apps.
- **Operators: the website can sit behind Cloudflare while voice goes straight to your server.** Voice media never used port 443; it is told its address by LiveKit after connecting, and that address is now set with `VOICE_ADDRESS` (an IP, a DNS name or `auto`; `vtt-admin voice-address`). The installer detects a Cloudflare-proxied domain, finds this machine's real address, and has Caddy trust Cloudflare for visitors' addresses (`TRUSTED_PROXIES`, `CLIENT_IP_HEADERS`). New `vtt-admin config show|set` for the `.env` settings.
- **Operators: a one-command server install.** On a blank Ubuntu or Debian server, `curl -fsSL https://raw.githubusercontent.com/AndyProsser/vtt-chat-app/main/infra/get.sh | sudo bash` asks for your domain and email, installs Docker, downloads the server, starts it, makes you the first Admin and prints a sign-in code and the next steps; `vtt-admin` then works from any directory, and running it again updates. It warns if your DNS record is missing, points elsewhere, or is a Cloudflare proxied record (voice needs DNS only). `vtt-admin` gains machine commands: `logs`, `restart`, `ps`, `backup`, `restore` and `update` (which stays on your current minor line), and asks for `sudo` when you are not in the docker group.
- **A scene change starts a new chapter, and the summaries know what the table heard and did.** While a session is recorded, the DM's scene changes (name and ambience) are noted in its timeline by default, and the operator can add character voices, party splits and individual sound effects by name with `RECORD_CUES` (names only, never audio). A scene that has a minute of talk after it opens its own chapter titled with the scene (shorter ones fold into the chapter before), the summaries are given these moments as cues rather than facts, and History shows a "Scene: name" line in the transcript and the scene name on its chapter summary. Adds a `POST …/recordings/voice-effect` route (the DM's app reports the voice) and a `markers` / `chapters` field on the records API (additive). Chapter and cue behaviour is covered by unit tests only so far.
- **The DM can write notes and manage the schedule from the web chat.** On `/app`, the DM gets a **+** button on Handouts (write a note in Markdown with a Write/Preview switch, save it as a draft or show it to the table, edit it later, show, hide or delete it) and a **Schedule a session** button on Sessions (title, date and time in your own time zone, length and notes; edit or cancel any upcoming session). Players' lists update live, and notes and session notes now show as formatted text in the web app. A shown handout that is edited now tells the desktop app to refresh too (`handout.changed`, additive).
- **Each language in `/say-<language>` has its own typeface**, in both apps: elegant italics for Elvish, a heavy slab for Dwarvish and Giant, a blackletter for Infernal, a rounded face for Halfling and Gnomish, handwriting for Goblin and Orc, and so on. The fonts ship with the app and load only the first time a line in that language is shown (about 150 KB in total, nothing at startup).
- **An Account page in the browser** (`/account`, in the header and the phone menu): change your display name and picture, see which recording notice you accepted and when, set or change your password (the form stays folded away until you press the button), and see every device you are signed in on and sign any of them out (or all the others). Changing the password signs your other devices out. Sign-out buttons need a second press to confirm.
- **Operators: purge raw audio when the next session starts** (off by default): `vtt-admin settings set audio-purge-next-session on` deletes the raw audio of a campaign's earlier, fully processed recordings when a new recording starts there. The text (transcripts and summaries) stays; recordings still being processed, and other campaigns', are never touched.
- **More summaries per recorded session:** a chapter summary for each part either side of a pause, and a summary from each player character's point of view, next to the session and DM-only ones.
- **Typed lines in the History transcript:** what was typed into the public chat during a recording now shows in the transcript among the spoken lines, marked "(typed)" (it was already in summaries and search). Out-of-character lines and whispers stay out.
- **Operators: NVIDIA GPU support for recording** (`infra/compose/compose.gpu.yml`), including GTX 10-series cards. Whisper and the language model leave the GPU a minute or two after the work is done. GPU defaults: Whisper `large-v3-turbo` and `qwen3:8b`.
- **Operators: an end-to-end smoke test** for the recording pipeline (`infra/records-smoke/compose-e2e.ts`).

- **The desktop app announces its protocol on the live connection too**; a server on a different protocol answers "update required" and the app shows the update strip instead of retrying.
- **A page-not-found screen** in the site's own frame for unknown addresses (it was a plain white text page).
- **Ask to join a table.** Someone with no campaign sees the tables that are open to requests (name, DM and player count) and can ask to join with an optional message; people who already have a campaign can ask to join others too. **The DM approves or declines** (not the operator), gets a badge and a notification for new requests, and can switch **Allow join** off in the campaign's settings to hide the table. Allow join is on by default. Operators can hide all listings with `vtt-admin settings set campaign-directory off`. You can have up to 5 requests open, and ask again 7 days after a decline.
- **Who is at the table, in the web chat.** An avatar strip (a rail on wide screens) shows everyone in the campaign with an online, away or offline dot and a DM tag. Hover with a mouse, or click or tap, for their character, race, class and level. The web chat's header now has a burger menu and a "Get the app" button, and the "To:" picker is gone (whisper with `/tell`, `/w` or `/dm`).
- **Chat commands, with autocomplete, in the desktop app and the web app.** Type `/` for the list. A plain line is in character; `/say` (quoted, serif), `/do` or `/me` (a stage direction) and `/ooc` (small, muted, tagged OOC) set how a line looks; `/tell name` or `/w name` whisper to one person (names complete as you type) and `/dm` whispers to the DM. `/say-elvish`, `/say-dwarvish` and the other D&D languages style the line to suit with a small "in Elvish" caption, and never change the words. `/late`, `/cant` and `/work` post an out-of-character note and set your RSVP for the next session; `/brb`, `/afk` and `/back` post a ready-made note. **Out-of-character lines are never recorded**, and stay out of transcripts, summaries and search. Chat lines carry a kind and an optional language (additive wire fields, so no protocol bump in 0.4).
- **The app warns when it and the server are on different versions** (MAJOR.MINOR), and shows both versions in Settings, Account. If the app is older it offers Update now; if it is newer it tells the player to ask their DM to update the server. Patch differences never warn.
- **The web app is the phone app, and the choice after sign-in depends on your device.** Phones and tablets go straight into the web app, already signed in, with no download options. Computers keep the desktop app as the default, with a secondary "Open the web version instead" button that signs you in to the web app without a second login.
- **A public `/full-app` page** explains what the desktop app adds over the web version (voice with echo cancellation and noise filtering, the recording consent cue, the DM soundboard and audio controls, tray quick-mute and hotkeys) and how to get it. The address is copyable, with a share button where the browser supports it, and the phone app's menu links to it.
- **A starter campaign for the first Admin.** If the first account has no campaign and the instance has none at all, one is created with a randomly chosen dry-humour name (for example "Several Goblins Short of a Plan") and the Admin becomes its DM. It happens at sign-in, so an existing first account gets one the next time it signs in, and `vtt-admin user create` does the same for a new first Admin. It can be renamed. How later accounts get into campaigns is unchanged.
- **A download page at `/download`** with a tab per system (Windows, macOS, Linux), each with its own step-by-step instructions and download button. Linux has a switch for `.deb`, `.rpm` and AppImage, each with its own commands. It opens on the visitor's own system and ends with the server address to type into the app. The landing page and the post-sign-in step link to it.
- **A landing page at the server's address**, with the app logo, a short "what is this" and the three ways in (invite code, sign in, request an account), and the same page frame, logo and phone-friendly layout on the join, connect and status pages. The landing page shows the dragon artwork, and a short looping clip on wide screens (never on phones, in data-saver, or with reduced motion).
- **A new Default theme** for the app: violet surfaces to match the web pages, an ember-orange highlight, a teal glow and a pink whisper edge, in light and dark. It is now what new installs start on; the other themes stay as they were, and nobody's chosen theme changes.
- **A faint watermark behind the chat** (tinted by the theme) and a small picture on the empty History, Handouts and Loot lists.
- **Visitors can ask for an account (off by default).** Turn it on with `vtt-admin settings set signup.requests on` and the server's front page shows a small "Request an account" form (name, email, optional message). Nothing is created until you approve: `vtt-admin signup list` shows who asked, `signup approve <id|email>` makes the account and prints a one-time sign-in code to hand over on a side channel, and `signup reject <id|email>` turns a request down. The person enters the code under "I have a sign-in code" and sees the recording notice at that first sign-in. `vtt-admin status` counts the requests waiting. The form is rate-limited, holds at most 200 open requests, and answers the same whether or not the address already has an account. This adds one public endpoint (`POST /api/signup-requests`) and a `signupRequests` flag in `GET /api/auth/providers`; 0.4 is unreleased, so no version bump.
- **Connect the app through the browser.** After joining on the web page, press **Open VTT Chat**, or type the short code it shows into the app. Or start from the app: press Connect, then scan its QR code with your phone (or open its link in any browser), sign in and approve at `/connect`. The button carries a long one-time link; if it will not open the app, "Can't open the app? Show a code" reveals a short code to type under "Have a code instead?" in the app (hidden until needed). Both last 5 minutes. The app never sees your password, and the server can change its sign-in methods without a new app.
- **Server images are published** to GHCR on every release (`vtt-chat-backend`, `vtt-chat-worker`), so a server pulls a release instead of building it. `setup.sh` pins the stack to its release line (MAJOR.MINOR), so `docker compose pull` takes bug-fix patches and never a new minor. `docker compose up --build` still builds from source.
- **The server keeps the app update feed current by itself.** It watches the GitHub releases and offers players the newest patch of its own MAJOR.MINOR, with nothing to approve. `UPDATES_SOURCE=github` (the Compose default) sends players to GitHub; `mirror` makes the server download, verify (against the app's update key) and serve the installers itself, keeping only the newest patch plus one previous. `vtt-admin updates sync` runs it now and `updates status` shows the source and what the mirror holds. `vtt-admin updates publish` still works for air-gapped servers.
- **Download links appear by themselves.** The front page (signed out) and the page after sign-in now show a download button for the visitor's system, with the other platforms as links and the Linux `.deb`/`.rpm` listed, taken from the release the server offers. Nothing to configure; `CLIENT_URL_WINDOWS`/`_MACOS`/`_LINUX` still override it. This adds an optional `linuxDeb`/`linuxRpm` to `GET /api/downloads` (additive).
- **Protocol check between app and server.** The app now sends the protocol version it speaks on every request, and `GET /api/version` reports the server's version and protocol. From this release on, an app on a different protocol from its server is stopped with a clear "update" message instead of half-working. Normal patch releases never change the protocol.

### Changed

- **Enter sends, Ctrl+Enter makes a new line**, in both the desktop app and the web chat (Shift+Enter works too; on a phone Enter stays a new line and Send sends). The desktop app's message box is now a taller, three-line box that holds multi-line messages.
- People using the web chat show as **On the web (chat only)** in the members lists of both apps, instead of "Offline (chat only)".
- A web chat tab whose session has ended (expired, or signed out elsewhere) returns to the sign-in screen with "Your session ended. Sign in again." instead of reconnecting forever.
- Sign out on the web waits for the server before showing signed-out, and says so if the server refuses.
- Web chat: Enter sends on a computer (Shift+Enter for a new line); the members rail follows live presence; the join-request box clears after sending; the sign-in header no longer clips on phones.
- **Settings, reorganised and tidier.** Five tabs: Profile, Campaign, Sessions, Audio and Notifications. Profile now holds your larger photo (click it to change it), your name (click the dotted underline to rename), sign-out as an icon at the top right, the theme, and at the bottom the app and server versions, updates and start-with-the-computer. Notifications have their own tab, General is now Audio, there is more padding, rows sit in tidy cards, and the Sessions tab's schedule button is an icon at the top right with a tooltip.
- Web chat: the card is the same width as the other pages on tablets and desktops, the bottom tabs show the same icons as the desktop app, and copy buttons are an icon with a tooltip.
- **Browser sign-in is now a secure, long-lived cookie.** The site and the web app (`/app`) keep you signed in for weeks: the cookie is HttpOnly (page script cannot read it) and refreshes each time you open the app, and only expires after the operator's offline limit (30 days by default) without you opening it. Pressing **Sign out** ends it. After signing in on a computer, **Open VTT Chat** comes first, then the web version, then a "Don't have the app yet?" download section. The header menu is now **Chat** (opens `/app`), **Download** and **Status**; Chat and Download show only while signed in, and the Home link is gone (the logo goes Home).
- `/app` now shares the Home pages' look and the app's Default colours, and is a centred card on desktop browsers.
- The app's version is now 0.4.0, matching the server.
- **Downloading the app needs a signed-in account.** The download page and `GET /api/downloads` require a session (visiting `/download` signed out shows a sign-in form first), and the home page's signed-in view shows the download steps in the page. Download links are no longer on the public status page, `/api/status` or the invite preview. The app's update feed (`/updates`) is unchanged.
- The app's signed-out screen now matches the web home page (hero artwork, server card). **Connect** opens the server's web app in your browser, and the app signs in by itself when you press **Open VTT Chat**. The code, QR and typed-code options moved under **Other ways to connect**.
- **Open VTT Chat now signs the app in straight away** (when it is signed out), with no extra button, and a link opens the main window instead of a second Settings window.
- **The app trusts the system's certificate store**, so a server on a private CA or an internal certificate (such as the local Caddy one) works once that CA is installed on the machine. `infra/compose/trust-local-ca.sh` does it on Linux for a local try-out. Servers with public certificates are unaffected.
- **The app no longer has a sign-in form.** Password, emailed-code and single sign-on sign-in now happen in the browser. **Wire change: this needs a matching 0.4 server and app (`PROTOCOL_VERSION` 2).** For development only, `VTT_DEV_SIGNIN=1` brings the old forms back in a collapsed Developer sign-in block.
- The app's **Have a code? Type it here** box takes any one-time sign-in code: a link code from the web page, an emailed code, a `vtt-admin user code` code (for a player with no browser at hand), or the code the single sign-on page shows.

### Fixed

- The Linux download format selector no longer overflows its card on phones; the chat box hint is shorter on phones.
- The server no longer offers a new release to the update feed or the download page until its Windows, macOS and Linux installers have all been uploaded (a half-published release used to hide the update from whoever was still missing).
- The web chat no longer scrolls 10-20px past the bottom of the page.
- Home, Download, Status and the web chat share one 640px column.
- Long install commands on the download page scroll inside their block instead of widening the page, and each has a Copy button.
- The server's update sync honours `UPDATES_INCLUDE_DEV=true` as well as `1`.
- The macOS updater archive is named with its architecture, so the server offers an Apple-silicon build only to Apple-silicon Macs (it was listed as Intel).
- **Under Docker Compose the server now sees each player's real address.** Caddy reaches the backend over the Compose network, which the backend did not trust, so every player shared one rate-limit bucket (one busy table could lock everyone out of sign-in for a few minutes). The new `TRUST_PROXY` setting (default `loopback`, `loopback, uniquelocal` in the Compose file) fixes it; the device-approval page shows the right address too.

### Known limits

- Deep links (Open VTT Chat) may not work on the Linux AppImage; type the code instead.
- The protocol check starts with this release. Apps up to 0.3.2 never sent it, so a 0.4 server does not tell them to update: their old sign-in keeps working until the player installs 0.4. A 0.4 app on a 0.3 server says the server is older than the app and should be updated.
- If the recording notice changed since you last accepted it, the web page asks you to accept it before it connects the app. The app itself cannot show the notice.
- Recording, transcripts and summaries are proven end to end with synthetic speech and have not yet been run on a real session with human voices; a very long (multi-hour) session is untested. If the server restarts during a recording, that recording is marked failed (its audio is kept) and the DM starts a new one.
- Voice groups and the DM's private talk are verified on the server and with synthetic audio; nobody has listened to them with real players yet. Voice over the internet (UDP through a firewall) has not been exercised on a public server.
- The Windows and macOS builds and the Linux `.rpm` are built by the release workflow but untested by a person. The one-command server install (`infra/get.sh`) has been run on a workstation, not yet on a blank server.
- There are no voice whispers: players whisper by text, and the DM speaks to one player with a private talk.

## [0.3.2] - 2026-11-11

Window placement and the app's name and packaging. No change to how the app talks to the server: it works with
any 0.3.x server.

### Changed

- The main window opens **600 px wide** and fills the screen from top to bottom with about 50 px of space above
  and below, centred across the usable area. It works from the space the system says is free (so a taskbar,
  dock or menu bar is left alone, on any side) and scales with the display. The first launch of this version
  forgets any remembered size and position once; after that your own changes are remembered again, unless the
  window would no longer fit on the screen.
  On Linux (Wayland) the desktop does not tell programs where its panels are, so the window leaves **120 px** at
  the bottom for a dock or taskbar. The app sets only the window's width and height, before it appears, and
  leaves the position to the desktop, which centres it on the screen you are using. The window always opens at
  that default, because a remembered size grew on each reopen and a remembered "maximised" state opened the
  narrow window full screen.
  The app keeps a short `window-layout.log` in its data folder (the numbers it saw and chose) to help diagnose
  a window that opens in the wrong place.
- The app is now called **VTT Chat** everywhere the system shows a name: Windows Task Manager, the Linux
  application menu and the macOS Dock. (It was "VTT Chat App".) Installer files are named `VTT.Chat_…` to match.
  Anyone who already installed 0.3.1 on Windows should uninstall "VTT Chat App" first, so the two do not sit
  side by side.
  On Linux the package is now named `vtt-chat` (it was `vtt-chat-app`); remove the old one first with
  `sudo apt remove vtt-chat-app` (or `sudo dnf remove vtt-chat-app`), or the two will fight over the same files.
- The `.deb` and `.rpm` ship AppStream data, so software centres (GNOME Software, KDE Discover) can show the
  name "VTT Chat", its icon and publisher once the app is installed.
- Linux packages now carry a description, publisher, homepage and license, so software centres show them
  instead of "(none)" and "unknown".
- Linux: the app is filed under a menu category and ships icons at several sizes; the macOS build now carries a
  proper `.icns` icon. The KDE tray lists the app as "vtt-chat".

## [0.3.1] - 2026-11-11

The first release. (0.3.0 was built but never published; everything in it is here.)

### Added

- **Voice and chat for a table.** Open-mic group voice from a system-tray app (Rust audio engine: echo
  cancellation, RNNoise background-noise filter with four levels, mains-hum notch filters), DM and player
  whispers, party splits, and a DM soundboard with scenes, loops and a character voice effect.
- **Session records.** Server-side recording per speaker with a spoken consent cue, then transcription,
  summaries (session, chapter, character, DM-only) and search that also finds typed chat, never whispers.
  Typed public chat during a recording goes into its transcript. A grace period keeps a recording going when
  the DM drops out.
- **Table content.** Handouts (notes, up to twelve pictures with flip and zoom, PDFs, captions) that open in a
  viewer from chat; loot cards, a party stash, SRD item search and CR-based loot rolls; session scheduling with
  RSVP and reminders; notifications with per-kind switches and quiet hours.
- **Accounts and campaigns.** Local accounts with a first-account Admin, invites by link, code or QR, per-campaign
  DM and player roles with a one-action DM swap, characters with portraits, and optional D&D Beyond
  character sync that shows ability scores, max HP, AC and passive perception.
- **Phone app** at `/app`: chat and whispers, sessions with RSVP, handouts with a flip-and-zoom viewer, history
  with search, and an install-to-home-screen manifest.
- **Retention and cleanup.** Raw audio can be deleted after a set number of days or on demand. The DM can
  delete a session's audio from the History window once the summary is good, and the server warns the DM
  3 days before it clears the oldest audio itself when free disk space is low (`AUDIO_DISK_PURGE=0` turns that off).
- **Operations.** `vtt-admin` for system tasks (first account, storage, backups, recordings, updates), backup
  and restore scripts, a public status page with disk use, Docker Compose and native installs.
- **Updates and releases.** The app updates from the player's own server, only when they click. Dev builds are
  a separate channel: **Settings → General → Include dev builds** (off by default).
- **Windows installer:** choose to install for **just you** or for **all users**.
- A styled dropdown, date picker, text fields and checkbox everywhere; no operating-system form controls.
- `.AppImage`, `.deb` and `.rpm` for Linux, an installer and an `.msi` for Windows, a `.dmg` for Apple-silicon Macs.

### Changed

- The Settings **Profile** tab leads with your account; status and idle settings follow in a tidier card.
- Dropdown lists open under their control and never run off the window.

### Fixed

- **Security:** a player who leaves a campaign is now cut off from its live chat and removed from its voice room
  at once. Every campaign route is covered by an access test.
- **Recording:** a server restart in the middle of a recording no longer leaves it recording invisibly and loses
  the audio; on start-up the leftover recordings are stopped, kept and processed.
- **Windows:** a black command window no longer opens beside the app.
- **D&D Beyond numbers:** hit points that grow per level and armor class that adds an ability (Draconic
  Resilience, Barbarian and Monk Unarmored Defense) are now counted.
- The History transcript no longer breaks on the speaker's name.

### Known limits

- Windows and macOS builds are not signed with a paid certificate, so first launch shows a warning
  ([how to get past it](docs/guides/INSTALLING-THE-APP.md)). Intel Macs are not built.
- Mage Armor and other spell effects are not counted in the D&D Beyond armor class.

[Unreleased]: https://github.com/AndyProsser/vtt-chat-app/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/AndyProsser/vtt-chat-app/releases/tag/v0.3.1
