# Protocol 7: the wire inventory (frozen 2026-12-16; to be built in 0.9.0)

This is the **contract freeze** for 0.9.0 ([ROADMAP Stage 17](../../../ROADMAP.md)), written from the approved and
proposed Stage 17 designs. The rule is Stage 15's and Stage 16's (Andy): every wire change for protocol 7 is decided and
written here **before 0.9.0 is built** and goes into the one bump; a field that turns up later waits for protocol 8.
A "wire change" is any new or changed field, route or message between server and apps
([VERSIONING-AND-DEPLOYMENT.md](../../architecture/VERSIONING-AND-DEPLOYMENT.md)): `PROTOCOL_VERSION` 6 → 7, the version
to 0.9.0, a 0.8 app cannot join a 0.9 server, and the guard (`backend/src/lib/wire/contract.ts` against
`shared/protocol.contract.json`) is updated from these rows at the start of 0.9.0, not before.

**Status: frozen 2026-12-16 (Andy), after approving every design below.** A row that turns up later waits for protocol 8. Row shapes are the _names and kinds_ of change;

**Built so far (Plan 1, 2026-12-16):** rows **1, 3, 4, 5, 6, 13 and 18**. Plan 2 (Lore Import, 0.9.1, 2026-12-16) built the behaviour behind row 5. The rest wait for Plans 3 to 5.
the exact field types are fixed in the design each row points to, and finalised when the guard is written. The pattern
that proved itself in 0.8.0 applies: the 0.9.0 server **stores and serves every row**, and later 0.9.x patches fill in
behaviour (the player map screen, the AI bridge's tools) without a second bump.

```mermaid
flowchart LR
  D[Stage 17 designs] --> I[This inventory]
  I --> F{Andy freezes it}
  F --> C[contract.ts + shared types]
  C --> S["0.9.0: server stores and serves every row<br/>+ Lore Import, welcome, handout reads, shelves"]
  S --> P["0.9.x patches: timer polish, memory edits,<br/>map, export/import, bridge, pictures"]
```

## The rows

Legend: **A** additive (an older reader ignores it), **N** new route or message, **C** changes an existing shape.

| #   | Row                                                                                                                                                                                                                              | Kind | Design                                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------- |
| 1   | `features` on the server: `ai`, `recording`, `bridge`, `playerMap`, so apps hide what a server does not run                                                                                                                      | A    | [Lore Import](2026-12-15-0.9.0-lore-import-design.md)                       |
| 2   | Lore Import: list, add and delete sources; start a build and its progress event; read and answer a review (notes, memory, handout, whisper and loot drafts, contradictions). The protocol 6 lore routes are removed              | N, C | [Lore Import](2026-12-15-0.9.0-lore-import-design.md)                       |
| 3   | Handout view gains `welcome` and `read`; routes `…/read` and `…/unread`                                                                                                                                                          | A, N | [Welcome and reads](2026-12-14-0.9.0-welcome-and-handout-reads-design.md)   |
| 4   | `unreadHandouts` on the campaign list and snapshot (players only)                                                                                                                                                                | A    | same                                                                        |
| 5   | The welcome's settings, resend and handout routes (DM only)                                                                                                                                                                      | N    | same                                                                        |
| 6   | `card` on `chat.whisper` and `recentWhispers`                                                                                                                                                                                    | A    | same                                                                        |
| 7   | Memory entries gain `flagged`, `status[]` and `parentId`; relations gain a DM-only `secret` kind                                                                                                                                 | A    | [Memory](2026-12-16-0.9.x-memory-edits-and-map-design.md)                   |
| 8   | Merge and undo routes, the tombstone, and merge, status and parent suggestion types in Suggested updates                                                                                                                         | N    | same                                                                        |
| 9   | The player map route (table-visible entries and relations only), **served only when `features.playerMap`**                                                                                                                       | N    | same                                                                        |
| 10  | The timer: a campaign timer record, routes to start, step, pause, resume and end, a `timer` event, and role-shaped state in the snapshot (no interval or next tick for players)                                                  | N, A | [One-shot tools](2026-12-16-0.9.x-one-shot-tools-design.md)                 |
| 11  | A `timer` kind for recording-timeline markers, and a quiet History line kind for ticks                                                                                                                                           | A    | same                                                                        |
| 12  | Prepared whispers: list, add and remove (DM only); the whisper route accepts the shelf entry's id so the server removes it after a successful send                                                                               | N, A | same                                                                        |
| 13  | Premade loot: `dropped_at` becomes optional; players' loot lists exclude undropped items; a drop route; DM list of the shelf                                                                                                     | C, N | same                                                                        |
| 14  | Saved splits: list, save, remove, apply, back, and an even split                                                                                                                                                                 | N    | same                                                                        |
| 15  | Handout previews: a preview reference on the handout view, served by the list                                                                                                                                                    | A    | [Smaller pictures](2026-12-16-0.9.x-smaller-pictures-design.md)             |
| 16  | Content export and import: start and download an export with its selection, import into an empty campaign and its refusal reasons, the file's format version                                                                     | N    | [Portability and bridge](2026-12-16-0.9.x-portability-and-bridge-design.md) |
| 17  | The AI bridge: the operator switch, per-campaign enable, token create and revoke, the grant (start, end, state), the write log, the MCP route, bridge suggestion types, and one retained previous version of an overwritten item | N    | same                                                                        |
| 18  | The protocol version: `PROTOCOL_VERSION` 7 in `shared/src/consts/index.ts` and `tauri-client/src-tauri/src/consts.rs`, regenerated `shared/protocol.contract.json`                                                               | C    | this document                                                               |

## What needs no wire change

- **The `/` commands themselves** (`/handouts`, `/history`, `/sounds`, `/recall`, `/campaign`, `/timer`, `/split`, `/ai`, the
  `prep` and `drop` forms): parsed in the app; the server enforces DM-only on the routes they call. For a player a DM-only
  command is swallowed and never sent as chat.
- **`/handouts share`:** uses the existing show and share routes.
- **The DM's memory map:** reads what the glossary route already serves, plus row 7's fields.
- **The timer's sounds and the banner:** content and UI.
- **Global shortcuts on Wayland:** desktop only.

## Rules

- **Role-shaped payloads.** The timer state (row 10) and the loot and handout views differ by role. A player's payload
  never contains a DM-only field, even absent or null.
- **DM-only means the server refuses it for anyone else**, not just that the app does not show it.
- **Nothing here reaches a player unshared.** Prepared whispers, prepared loot, saved splits, drafts and bridge
  suggestions are DM-only until the DM acts.
- **A feature a server does not run is hidden** (`features`), and its routes are absent or refuse cleanly.

## Calls to check (my calls)

- **One bump for everything**, including rows whose screens land later (9, 16, 17). The cost is a few routes the first
  release does not use; the benefit is no protocol 8 for 0.9.x.
- **Row 12 removes the shelf entry on send** in one server step, so a crash between the send and the removal cannot send
  the same whisper twice.
- **Row 13 hides undropped loot by the list's filter, not by a separate table**, so a drop is one update.
- **Row 17 is last in the order of building** (0.9.x), and its token and write-log shapes are finalised there.

## Order of building (proposed)

1. Row 1 and Lore Import's first steps, the welcome and the handout reads (the 0.9.0 release as designed).
2. The one-shot tools (rows 10 to 14), since they serve the one-shot test.
3. Memory edits (rows 7 to 9) and previews (row 15).
4. Export and import (row 16), then the AI bridge (row 17), last, because it relies on premade loot, memory review and
   stable content shapes.

Each step ends in something a DM can try on a dev build. The inventory is frozen before the first of them starts.
