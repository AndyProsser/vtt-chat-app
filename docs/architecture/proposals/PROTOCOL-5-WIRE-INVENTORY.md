# Protocol 5: the wire inventory (draft, 2026-12-02)

This is the **contract freeze** for 0.7.0 ([ROADMAP Stage 15](../../../ROADMAP.md)). Andy's rule (2026-12-02): every wire
change for protocol 5 is decided and written here **before 0.7.0 is built**, and goes into the one bump; a field that
turns up later waits for 0.8.0 (protocol 6, campaign memory). A "wire change" is any new or changed field, route or
message between server and apps, which the project counts as a MINOR bump
([VERSIONING-AND-DEPLOYMENT.md](../VERSIONING-AND-DEPLOYMENT.md)).

**Status of this document:** a first draft by Claude from the roadmap notes. The **fields, routes and messages below are
my reading, not decisions**; each row's open questions are for Andy, and a row is only frozen once its questions are
answered and the row is marked ✅. The contract guard (`backend/src/lib/wire/contract.ts`) is updated from the frozen
rows, not before.

```mermaid
flowchart LR
  I[This inventory] --> F{Andy freezes a row}
  F --> C[contract.ts + shared types]
  C --> S[server stores and serves it, 0.7.0]
  S --> U0[small uses in the apps, 0.7.0]
  S --> U1[handouts and history, 0.7.1]
  S --> U2[GM aside, mute, activity, 0.7.2]
```

## The rows

| #   | Item                                        | Wire change (my reading)                                                                                                                                                                                                                                                | Open questions                                                                                                                                        | Built in                                         |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1   | **Create-disabled flag**                    | A `canCreateCampaign` boolean for the signed-in account (account or campaign-list response): true when `campaignCreation` is open or the account is the Admin. An older server omits it, and an app treats a missing flag as "allowed".                                 | On the account response or the campaign list?                                                                                                         | 0.7.0                                            |
| 2   | **Game Master's name on every table**       | An additive `dmName` (display name) on each item of `GET /api/campaigns`.                                                                                                                                                                                               | Also the DM's avatar?                                                                                                                                 | 0.7.0                                            |
| 3   | **Device details**                          | Per session: OS and version, browser and version, device type and name, first and last seen, last address. **Check first** what the server already keeps (the sign-in request's user agent, the app's platform and version): only what it does not keep is a new field. | Is the browser's user agent enough for phones, or does the web app send more? Keep the last address at all (privacy)?                                 | 0.7.0                                            |
| 4   | **History title in the list**               | A `title` on each item of the recordings list.                                                                                                                                                                                                                          | None; the storyteller already writes it.                                                                                                              | 0.7.0                                            |
| 5   | **Favourites and hot slots, per account**   | A per-account store: `favourites` (ordered list of sound ids) and `hotSlots` (keys 1 to 5 mapped to a sound id), read and written through new routes; changes pushed to the account's other devices. The 0.6.7 Favourites card is unchanged.                            | Does **Recent** (last 20) move to the server too? A limit on favourites?                                                                              | 0.7.0 (store), the key bindings in a 0.7.x patch |
| 6   | **`/npc` speaker**                          | An optional `speaker` on chat `send` and on `ChatMessage`, accepted only from the campaign's DM. The graph picker is Stage 16.                                                                                                                                          | None.                                                                                                                                                 | 0.7.0 (field), 0.7.2 (command)                   |
| 7   | **Handouts: pins, archive, audience, tags** | Per-person `pinned` and `archived`; an `audience` (the party, or chosen player ids); a player's re-share; a `tags` list; filters; all on the handout routes.                                                                                                            | Does a hidden handout show the others "something was shown"? Does History keep it for those it was shown to?                                          | 0.7.0 (fields), 0.7.1 (UI)                       |
| 8   | **Session read and unread**                 | A table of (player, recording, read-at); a route pair to mark read and unread; the unread count on the campaign snapshot. A session is read after 5 seconds open.                                                                                                       | None beyond the roadmap.                                                                                                                              | 0.7.0 (fields), 0.7.1 (UI)                       |
| 9   | **Search results name their session**       | The session (recording id and chapter or tab) on each search hit.                                                                                                                                                                                                       | Which tab does a hit open on?                                                                                                                         | 0.7.0 (field), 0.7.1 (UI)                        |
| 10  | **Activity on the tables you are not in**   | The server counts or pushes chat for a person's other tables: a per-campaign counter on the campaign list and a push message on the one socket.                                                                                                                         | What counts as activity; a count or a dot; how it stays quiet. **Needs a short design with Andy.**                                                    | 0.7.0 (shape), 0.7.2 (build)                     |
| 11  | **The Game Master takes a player aside**    | A `GM aside` state (who, started-at) visible to everyone, the control messages to start and end it, and server-side LiveKit track subscription so only the two hear each other. Never recorded or transcribed.                                                          | One key or one click; timed or open-ended; can the rest still hear soundboard and scene effects; text as well as voice? **Needs a design with Andy.** | 0.7.0 (shape), 0.7.2 (build)                     |
| 12  | **The Game Master mutes a player**          | A `muted by the GM` state on a participant (visible to the player and the table), a control message, and a server action that stops their track (LiveKit `MutePublishedTrack` or removing publish permission). Their audio while muted is not recorded.                 | Timed or until undone; can a muted player still type; does it end when the recording stops?                                                           | 0.7.0 (shape), 0.7.2 (build)                     |
| 13  | **Open a player's character sheet**         | **May be no wire change**: needs the sheet address (today held server-side) sent to the other members of the table.                                                                                                                                                     | Who may open whose; the phone app too?                                                                                                                | 0.7.2                                            |

## What is not wire (so it is not in this table)

The 0.6.7 findings 1, 3, 4 and 5 (the Manage tab, the Sound drawer, smoother panels, the claimed-item delete), the
service upgrades (Valkey 9.1, Postgres 18), voice tuning, longer audio slices, and the soundboard extensions. They have
their own place in the Stage 15 release plan and need no field.

## Reserved for protocol 6 (0.8.0), so not here

Everything about campaign memory: the glossary entry fields (`kind`, `gist`, `source`, `tableKnows`), the lore-import
routes, the knowledge graph, and `/npc` choosing from the graph. They are designed first in Stage 16; this inventory
is closed to them.
