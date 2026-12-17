# Sync Protocol (Draft)

How the clients and the server stay in step. **Status: draft defaults chosen by Claude, accepted by
Andy as a starting point (2026-11-05) — expected to change once real traffic is measured.** Implemented in `backend/src/lib/realtime/` against in-memory stores; the Valkey-backed buffer is written (`ValkeyReplayBuffer`) but only tested against a fake server. The Rust client is `tauri-client/rust-sync/` (verified once against the real backend).

Builds on the archived "Plan B" (bounded replay buffer + snapshot fallback); see
[docs/archive/](../archive/README.md). Principles come from
[STATE-AND-RESILIENCE.md](STATE-AND-RESILIENCE.md): the server is truth, clients are caches, hidden
is the default.

## Shape of the traffic

Sessions run 4–8 hours, with **7–30 days between them**, and chat outside sessions is rare
(scheduling, updates, summary-ready, loot, level-up guidance). That drives the design:

- Most clients reconnect after **days offline**, not seconds → the normal path is **snapshot**.
  The replay buffer exists only for blips (network drop, sleep/wake) during a live session.
- Idle (no audio) traffic must be almost nothing: online/offline only.
- Live (audio connected) traffic is frequent and small: speaking, typing, mute, stats.

## Transport split

| Carries                                                                                                         | Channel                                                 | Why                                             |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------- |
| Speaking, typing, mute/audio state, presence, chat, whispers, recording status, notifications, connection stats | **WebSocket** (owned by the Rust core, not the webview) | Many small, frequent events; one ordered stream |
| Create user, password/profile change, create campaign, file/handout upload                                      | **REST**                                                | Rare, large, request/response                   |
| Character sync (DDB import)                                                                                     | REST to start; WS later if it proves chatty             | Rare                                            |
| Audio                                                                                                           | **LiveKit** (UDP)                                       | Media                                           |
| LiveKit data events                                                                                             | Only where a WS round-trip is a poor fit                | Default is WS                                   |

## Envelope

JSON text frames, versioned from day one:

```json
{ "v": 1, "t": "chat.message", "id": "01J…", "seq": 18234, "ts": 1762300000000, "d": {} }
```

- `v` protocol version; the server refuses unknown majors with a clear "update the app" error.
- `t` dotted type (`presence.update`, `speaking.start`, `recording.status`, `stats.report`, …).
- `id` client-generated ULID, used to dedupe retried sends.
- `seq` assigned by the server per campaign stream; absent on client→server frames.
- `ts` server time for server frames.

## Auth handshake

The `auth` frame may carry `protocol` (an integer: the client's `PROTOCOL_VERSION`). A server on a different protocol answers
an `error` frame with code `update_required` (`serverVersion`, `serverProtocol`, `clientProtocol`, the same body as the REST 426) and closes with code 4400; the desktop app treats it as final (no reconnect) and shows the update strip. A missing
`protocol` is accepted (the same-origin web app, and apps up to 0.3.2). A browser WebSocket upgrade with a missing or dead
session cookie gets HTTP 401 and no socket; a live socket whose session is revoked or expires receives `auth.revoked`.

A browser's WebSocket is signed in from its session cookie at upgrade, only when `Origin` matches the server, and
sends no `auth` frame. Other clients (the desktop app) send `auth {token}` as below.

Connect, then send the first frame `auth` with the session token within 5 s or be dropped. The
token is **not** put in the URL (it would land in proxy logs). Revoked or expired sessions get an
`auth.revoked` frame and close; the client then returns to the sign-in screen. This is the
remote-revocation path ([CLAUDE.md §11](../../.claude/CLAUDE.md)).

### Connecting the app (REST, protocol 2)

The app gets its session without a sign-in form ([APP-SIGN-IN.md](APP-SIGN-IN.md)). All are REST, none touch the WebSocket.

| Endpoint                         | Auth                       | Purpose                                                                                                                                                                                                                                           |
| -------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/link-codes`      | signed in                  | returns `{code, linkToken, expiresAt}`: two 5-minute single-use credentials for the app (long token for the deep link, short typed code), redeemed at `POST /api/auth/magic-link/redeem`; `403 consent_required` if the account's notice is stale |
| `POST /api/auth/device`          | none (rate-limited)        | the app starts a device request: `{requestId, userCode, pollSecret, expiresAt}`; optional `deviceLabel` (capped at 80 chars, control characters stripped)                                                                                         |
| `POST /api/auth/device/poll`     | `requestId` + `pollSecret` | `202 {pending}`, then `200 {user, sessionToken, needsConsent}` once, then `404`. Own limiter: 1500 per 5 minutes per address                                                                                                                      |
| `GET /api/auth/device/:userCode` | signed in                  | what the approval page shows: the device label, address and age                                                                                                                                                                                   |
| `POST /api/auth/device/approve`  | signed in                  | `204`; the request is approved once, atomically; `403 consent_required` if the approver's notice is stale                                                                                                                                         |

**`PROTOCOL_VERSION` is 2** (was 1): these endpoints and the removal of the app's password, code and SSO path are a wire change, but the check only works from 0.4 on. A 0.4+ app sends `x-vtt-protocol` and is refused with `426 update_required` by a server on another protocol. Apps up to 0.3.2 never sent the header, so a 0.4 server serves them as it serves a browser (their password and code sign-in still work server-side). A 0.4 app on a 0.3 server gets a 404 from `POST /api/auth/device`, which the app reports as `server_too_old` ("this server is older than the app"). The WebSocket frame protocol in `backend/src/lib/realtime/protocol.ts` carries its own `v` and is unchanged.

## Reconnect and replay

1. Client reconnects and sends `resume { campaignId, lastSeq, epoch }`.
2. If `epoch` is the stream's current epoch **and** `lastSeq` is still inside the replay buffer → server replays the gap.
3. Otherwise → server sends a **snapshot** (campaign, roster, recording status, unread
   notifications, the newest 50 public chat lines read from Postgres) and the client replaces its cache.
   Older chat is paged over REST (`GET …/chat?before=`).

Defaults: buffer the last **500 events or 10 minutes per campaign stream**, whichever is smaller.

**Epochs.** A sequence number only means something within one event stream. Whenever the stream is lost — the backend restarts with an in-memory buffer, Valkey is flushed — numbering starts again from 1, and a client holding "seq 3" from the old stream would be told it is up to date with a _different_ stream, silently skipping events. So every stream has an **epoch** (a random id created with the stream). `snapshot` and `resumed` carry it, the client stores it beside its sequence number and sends both back, and a missing or different epoch always gets a snapshot. (Found while designing the Valkey buffer; fixed in both the TypeScript hub and the Rust client.)
Reconnect uses exponential backoff with jitter, capped at 30 s.

## Recording frames

| Frame                                                                         | Direction                | Meaning                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recording.status` `{campaignId, recordingId, status, startedAt, processing}` | server → all in campaign | A transition just happened: `STARTED`, `PAUSED`, `RESUMED` or `STOPPED`. Not buffered for replay. `startedAt` is epoch ms on the server's clock (drives the REC timer). `processing` (protocol 4) is `local` or `offsite`: where the session's content is processed, for the notice every participant sees; `recording.state` carries it too. |
| `table.hangup` `{campaignId}`                                                 | DM → server              | "End Session" (0.8.1): refused (`conflict`) while a recording is open. The server's `table.hangup` `{campaignId, seconds}` starts each other app's countdown. Not buffered for replay; an app that reconnects with `lastSeq` while it runs is sent the seconds left.                                                                          |
| `table.rules` `{campaignId, rules}`                                           | server → one client      | The operator's end-of-session timings (`TableRules`), after `recording.state` (0.8.1).                                                                                                                                                                                                                                                        |
| `recording.auto` `{campaignId, event, reason}`                                | server → the DM          | The server paused or stopped a forgotten recording: `event` `PAUSED` or `STOPPED`, `reason` `quiet`, `paused-too-long` or `too-long` (0.8.1).                                                                                                                                                                                                 |
| `recording.state` `{campaignId, recording}`                                   | server → one client      | Sent after every `snapshot` **and** `resumed`: `null`, or `{recordingId, status: IN-PROGRESS                                                                                                                                                                                                                                                  | PAUSED, acknowledged, startedAt}` for that viewer. |
| `recording.ack` `{campaignId, recordingId}`                                   | client → server          | "I heard the start cue." Stale ids are refused (`stale_recording`).                                                                                                                                                                                                                                                                           |
| `recording.ack.update` `{campaignId, recordingId, userId}`                    | server → DMs             | Who has heard it.                                                                                                                                                                                                                                                                                                                             |

See [RECORDING-AND-SUMMARIES.md](RECORDING-AND-SUMMARIES.md#the-consent-loop-as-built-2026-11-05) for the full loop.

## Presence and stats tiers

| Client state              | What it sends                                                                                                                                     | Cadence       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| App running, **no audio** | online/offline only (WS ping/pong is the heartbeat)                                                                                               | 30–60 s ping  |
| **In a voice session**    | `stats.report` (RTT, jitter, packet loss, audio level health, reconnect count)                                                                    | every **5 s** |
| In a voice session        | `speaking.*`, `audio.state` (mute/unmute, and the player's `status`: online, away, offline; see [STATUS-AND-PRESENCE.md](STATUS-AND-PRESENCE.md)) | on change     |

- Stats are delivered only to subscribed DM/Admin clients (the connection-status screen), never
  broadcast to all players.
- The server keeps only the latest sample per user plus a short rolling window for the screen; it is
  not a metrics database.
- Speaking and audio-state events are also written to the recording's timeline metadata
  ([RECORDING-AND-SUMMARIES.md](RECORDING-AND-SUMMARIES.md)).

## Offline delivery

Notifications (summary ready, schedule changes, loot, level-up guidance) are **stored server-side**
and delivered in the snapshot on next connect. An optional email nudge (needs SMTP) can cover
players whose app isn't running; it is never required.

## Where live state lives (Redis/Valkey, with a fallback)

Three tiers, chosen by how much it hurts to lose the data:

| State                    | Examples                                                                                                                                        | Lives in                                                                                   | If the store is down                                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live connection state    | who is online, speaking, typing, mute, latest stats sample                                                                                      | **in the backend process** (a map per socket), mirrored to Redis/Valkey only if configured | Nothing lost: clients are still connected and re-announce on reconnect. The process is the truth for its own sockets.                                         |
| Short-lived shared state | replay buffer (500 events / 10 min), per-recording cue acknowledgements (TTL), pub/sub between `backend` and the `ai` worker                    | **Redis/Valkey**, with an **in-memory implementation behind the same interface**           | Falls back to memory: a backend restart then forces a snapshot instead of a replay, and acknowledgements are re-asked (one extra cue). Annoying, never wrong. |
| Durable facts            | accounts, sessions, memberships, consent, recording status and its **timeline metadata** (speaking indicators, mute, join/leave), notifications | **Postgres**                                                                               | This is the real failure; the server says so and stops accepting changes rather than guess.                                                                   |

**Postgres is not the fallback for live state.** Speaking events and 5-second stats samples would turn into constant writes for data that is worthless a minute later. The exception is the recording timeline: those events are part of the record, so they are batched and written to Postgres during a recording whatever Redis is doing.

**Decided (Andy, 2026-11-05): Valkey.** Redis stays a drop-in alternative. The code speaks the Redis protocol and use only strings, hashes, sets, TTLs and pub/sub, so either server works with the same client. Valkey is the BSD-licensed fork (Linux Foundation) made after Redis changed its licence; for a project whose point is that anyone can self-host it, Valkey is the default the install script sets up; plain Redis is accepted where Valkey isn't packaged. A Redis-compatible server is needed anyway because LiveKit Egress requires one for recording ([DEPLOYMENT-AND-TRANSPORT.md](DEPLOYMENT-AND-TRANSPORT.md)). **Unverified:** that LiveKit server and Egress run cleanly against Valkey, and which Ubuntu LTS ships a `valkey` package. Check both in the audio spike smoke test.

A single-node install (the default) works with no Redis-compatible server for the backend at all; it is needed for Egress, and used by the backend once the `ai` worker is a separate process.

## Open

- Max frame size and rate limits per connection.
- Whether chat history paging uses WS or REST.
- Exact `stats.report` fields once measured in the audio spike.

## Chat kinds and languages

A chat line carries `kind` (`chat`, `say`, `do`, `ooc`; missing means `chat`) and, on `say` only, an optional `lang` key
from the built-in language table in `shared/`. The client frame is `chat.message {campaignId, text, kind?, lang?}`
(a whisper adds `to` and carries no kind); the public `chat.message` event, `snapshot.recentChat` and the REST chat
listing carry the fields back. The server validates both and answers `error` frames `invalid_kind` / `invalid_lang`.
Out-of-character lines are filtered out of the recording timeline and search on the server. The fields are additive, so
the 0.4 line needed no protocol bump. Rust only carries them; commands are parsed in `shared/` (TypeScript).

## Join requests

Server events: `join.request` (to the campaign's DM) `{campaignId, requestId, status: 'pending' | 'withdrawn', userId,
displayName?, message?, createdAt?}`, a new or withdrawn ask; `join.decided` (to the requester) `{campaignId, requestId,
approved}`, after which the client refetches `GET /api/campaigns`. Notification kinds `join_request` (DM) and
`join_decision` (requester) arrive through the normal notification frame. A person with no campaign has no socket
(the socket opens once a campaign is), so the web app polls the open-tables list while it is visible.

## Roster: how someone is connected

**`campaign.updated`** (`{campaignId}`, protocol 3) tells a campaign's connected members that its name, description or Public/Private setting changed. It carries no content: each client re-reads `GET /api/campaigns`, which is what enforces what they may see. The desktop app does this in the main window only, which also refreshes every open window. The REST side is `PATCH /api/campaigns/:id` (DM only: `name`, `description` up to 4,000 characters, `allowJoin`) and `DELETE /api/campaigns/:id/invites` (DM only: stop every invite link in use).

Each roster member carries `via` (`'app'` or `'web'`, `null` when offline), and `presence.update` carries it when someone
comes online. It is `app` if any of their connections is the desktop app (frame token), otherwise `web` (a browser
session cookie). Clients use it only for wording: a person out of voice on the web app reads "On the web (chat only)"
instead of "Offline (chat only)". It is an additive field, so the old wording is what an older client still shows.

## Protocol 7 (0.9.0): what has been added

Frozen in [the protocol 7 wire inventory](../superpowers/specs/2026-12-16-protocol-7-wire-inventory.md). Built so far
(Plan 1): rows 1, 3, 4, 5, 6, 13 and 18. `PROTOCOL_VERSION` is **7**.

| Row | Wire                                                                                                                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `GET /api/version` carries `features` (`ServerFeatures`, `shared/src/types/features.ts`): the optional features this server runs; the operator sets them with the environment (`featuresFromEnv`)                                                                       |
| 3   | A handout view gains `read` and `welcome`; `POST …/handouts/:id/read` and `/unread` (a per-person mark in `handout_marks.read_at`; migration 0072 marks everything read)                                                                                                |
| 4   | `unreadHandouts` on each campaign of `GET /api/campaigns` and on a player's snapshot (never the DM's); the count is of handouts visible to that player, not archived, not read                                                                                          |
| 5   | `GET`/`PUT …/welcome` (the note), `POST …/welcome/send` (send again), `POST …/welcome/handout` (create or replace), all DM-only; the one welcome handout is a partial unique index on `handouts.welcome`                                                                |
| 6   | `card` (a snapshot of the handout card) and `welcome` on a chat line and in `recentWhispers`; the DM's own `listChat` leaves their welcome lines out                                                                                                                    |
| 13  | `loot_items.dropped_at` may be `NULL` (prepared, on the DM's shelf; migration 0074). `POST …/loot/prepared` (DM) prepares, `POST …/loot/:id/drop` (DM) drops it, optionally renamed or given to a player. A player's list, snapshot, events and counts never include it |

A prepared item is "not found" to every player-facing path (claim, split, confirm, stash) and to `redrop` and `assign`:
it has to be dropped first. The DM may delete one from the shelf.

## Protocol 6 (0.8.0): what was added

Frozen in [the protocol 6 wire inventory](../tracker/specs/2026-12-04-protocol-6-wire-inventory.md); all DM-only.

| Row | Wire                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `GET /api/campaigns/:id/recall?q=&sessions=` → `RecallResult` (`shared/src/types/recall.ts`): up to 3 entries, 10 passages; `403` for non-DMs, `409 recall_off` when the operator has it off                                                      |
| 2   | `GET …/recall/passages/:passageId` (context, marks nothing); `POST …/recall/marks` `{ passageId } \| { entryId }` → `204`                                                                                                                         |
| 3   | `recall: 'off' \| 'learning' \| 'ready'` on the DM's snapshot only; server event `recall.state` `{ campaignId, state }` to the DM                                                                                                                 |
| 4   | Glossary entries are `GlossaryEntry` (`shared/src/types/glossary.ts`): memory fields, relations, `pendingGist`; `POST …/glossary/:id/pending` `{ accept }`; `DELETE …/glossary/:id/relations/:rid`                                                |
| 5   | `/api/campaigns/:id/lore` (DM only): overview; `sources` (JSON text, or a file’s raw bytes with `?name=`), `sources/:id` read, edit, delete and `:id/read` to retry; `build`; `review` and `review/:itemId` to accept or skip; event `lore.state` |

## Protocol 5 (0.7.0): what was added

**Added in 0.7.1, deliberately after the freeze (Andy, 2026-12-03):** three more additive fields on each item of
`GET /api/campaigns`: `dmUserId`, `dmAvatarUrl` (null when the DM has no picture) and `playerCount` (the DM not counted),
for the table cards. `PROTOCOL_VERSION` stays 5 because nothing breaks either way: an older app ignores them, and a
newer app on a 0.7.0 server finds them missing and shows initials and no count.

Every item is **additive**: an app that does not know a field ignores it, and an app talking to a server that lacks one
treats it as the old behaviour (a missing `canCreateCampaign` means allowed). The protocol number still changes, so a 0.6
app and a 0.7 server do not mix. The decisions behind each item are in
[PROTOCOL-5-WIRE-INVENTORY.md](../tracker/specs/2026-12-02-protocol-5-wire-inventory.md); the 0.7.0 server **stores and serves** them, and
the screens for handouts and history are built in 0.7.1 (no further wire change), and the rest (the DM's aside, mute, activity) arrive in 0.7.2.

| Where                                                                        | What                                                                                                                                                                 | Notes                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/campaigns`                                                         | `canCreateCampaign`; per item `dmName`, `unreadChat`, `unreadWhispers`                                                                                               | Counts are capped at 999, per account, and the first listing of a table starts counting from then. No message text.                                                                                                  |
| `POST /api/campaigns/:id/chat/read`                                          | marks the table's chat read for the caller                                                                                                                           | 204.                                                                                                                                                                                                                 |
| `table.activity` `{campaignId, kind}`                                        | server → a member's connections **not viewing** that table                                                                                                           | `kind`: `chat`, `whisper`, `recording`. Never carries text, sender or id; a whisper goes only to its recipient; never to the sender's own devices.                                                                   |
| `GET /api/auth/sessions`                                                     | per session `deviceOs`, `deviceBrowser`, `deviceKind`                                                                                                                | From the sign-in's User-Agent. No address is kept.                                                                                                                                                                   |
| `handout.shown` (additive, 0.7.2)                                            | `audience`: `"all"` (the whole party) or `"some"` (chosen players), so the chat card can say which                                                                   | An older app ignores it; the same word comes from the handout list's `visibility` for a card rebuilt after a restart.                                                                                                |
| `chat.message` with `speaker` (`/npc`)                                       | `from` is `{ userId: "", name: <speaker> }` for everyone who is not a DM; the DM's copy is whole                                                                     | One function (`npcView`) for live, replay, snapshot and History.                                                                                                                                                     |
| `PATCH /api/auth/me`                                                         | `emailDigest` (boolean, default false: opt-in, decided 2026-12-04)                                                                                                   | The digest job itself is 0.7.2.                                                                                                                                                                                      |
| recordings list                                                              | `title`, `read`                                                                                                                                                      | `title` from the tale's first heading.                                                                                                                                                                               |
| `POST .../recordings/:id/read` and `/unread`                                 | per account                                                                                                                                                          | 204; idempotent.                                                                                                                                                                                                     |
| recordings search                                                            | per hit `title`, `startedAt`, `tab`                                                                                                                                  | `tab` is `tale`, `heroes`, `story`, `notes` or `transcript`.                                                                                                                                                         |
| `snapshot`                                                                   | `unreadSessions`                                                                                                                                                     | Absent when the server does not count them.                                                                                                                                                                          |
| `GET` / `PUT /api/soundboard/prefs` and `sound.prefs`                        | favourites (≤ 200) and hot slots `1`–`5`                                                                                                                             | The event goes to all the account's connections. Recent stays on the device.                                                                                                                                         |
| `chat.message`                                                               | optional `speaker` (1–64 chars), DM only                                                                                                                             | A player sending one is refused `forbidden`.                                                                                                                                                                         |
| handouts                                                                     | `tags`, per-person `pinned` and `archived`; `PUT .../:id/me`; `POST .../:id/share-party`                                                                             | A hidden handout is never listed or fetched by anyone it was not shown to. Sharing is one conditional update.                                                                                                        |
| `party.state.aside`                                                          | `startedAt`; `party.aside` with `userId: null` is accepted from the aside's player too                                                                               | Starting stays DM-only.                                                                                                                                                                                              |
| `party.state.parties[].colour`                                               | A colour slot (0 to 7), given to a group when it is made and kept until it is removed                                                                                | The lowest free slot is used, so removing a group never recolours the others. The app maps the slot to a pill colour.                                                                                                |
| `chat.message.kind = 'notice'` (also in `recentChat` and `GET /chat`)        | A line the server writes when voice groups change ("Mira joined Cellar", "The table is together again", the private-talk lines): stored, sent to everyone, no sender | Kept like any chat line, so it survives restarts and table switches. Not unread chat, never sent by a person (`invalid_kind`), not an utterance for the recording (the timeline already notes group changes itself). |
| `player.mute` `{campaignId, userId}` → `player.muteRequested` `{campaignId}` | DM → server → that player's connections at the table                                                                                                                 | A request: no server state, no unmute frame.                                                                                                                                                                         |
| loot items (DM's view)                                                       | `locked`                                                                                                                                                             | A player has claimed it on their sheet, so removing it is refused. No names; players never get it.                                                                                                                   |
| roster `character`                                                           | `sheetUrl`                                                                                                                                                           | The public D&D Beyond address of the linked sheet; the apps open it in the default browser.                                                                                                                          |

### Notes saves that check first (0.9.1)

`POST /api/campaigns/:id/gm/notes/save` takes `{ body, base }`, where `base` is the `updatedAt` the editor started from
(`null` when there was no page), and answers `409` if the page has changed since. `PUT /gm/notes` still replaces the page
unconditionally: it is what "Save mine anyway" uses, and what a client talking to an older server falls back to.
