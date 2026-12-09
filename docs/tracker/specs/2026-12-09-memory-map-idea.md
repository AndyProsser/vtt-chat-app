# The memory map and merging entries (idea, captured 2026-12-09)

**Status:** an idea, not a plan. Captured from Andy's note at the close of 0.8.2, to be designed properly for a later build. Nothing here
is built. Open questions are at the end.

## Why

0.8.2 made the Glossary the memory screen (gist, "heard in N sessions", relations, suggested updates). It is still a **list**. A list
answers "what is Gary?" but not "who is connected to Gary?", "who lives in the Kestrel Mine?" or "what have the players beaten?". The data
to answer those is already stored; only the picture is missing. Two related problems sit beside it: the same thing recorded twice under
different names (a magic sword called by its name in one session and by its description in another), and the DM knowing two people are
one when the AI could not.

## What the data already holds

| Needed for a map                        | Where it is today                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| Nodes, with a kind                      | `campaign_memory` entries: person, creature, place, group, quest, item, thread |
| Edges, with a sentence saying why       | `memory_relations` (`fromId`, `toId`, `fact`), read by `GET gm/glossary`       |
| How important a node is                 | the ranking score (`times_seen`, `times_recalled`, recency, open quest)        |
| When it appeared                        | `firstSeen`, `lastSeen`, evidence rows per session                             |
| Who may know it                         | `visibility` (`table` or `dm`)                                                 |
| "The AI thinks these might be the same" | name near-misses already go through `glossary_suggestions` (0.8.2)             |

Missing: a **status** (defeated, lost, collected: only quests and threads have `resolved`), a **flag**, and any way to **merge**.

## The map (sketch)

- A force-directed graph of the campaign's entries. Colour and shape by kind; size by importance; DM-only entries marked.
- **Click** a node: the view centres on it, its neighbours stay bright and the rest fades. The sentence on each edge shows on hover.
- **Places hold people.** An edge like "lives at" or "guards" pulls its people into a loose group around the place, so "the Kestrel
  Mine and who is in it" is visible without a separate view.
- **Filters:** by kind, by status (open, defeated, collected), and **"as of session N"**, a slider that replays what the DM knew then.
- **Right-click:** edit, delete, flag or unflag, set status, **merge into…**, open in Recall, show the sessions it appears in.
- A **list view stays** (it is the accessible one, and what the keyboard and screen reader use). The map is a second way in, not a replacement.
- Light and dark follow the OS, as everywhere. The simulation stops once settled, so an open map costs nothing at rest.

## Merging

Two cases, which want different handling:

1. **The AI notices.** Similar items or people that look like one thing (same kind, close names or gists, mentioned together). It joins
   the existing **Suggested updates** inbox as "These may be the same: merge?", with Accept and Dismiss. A dismissal is remembered, as
   name suggestions already are.
2. **The DM decides.** Drag one dot onto another, or "Merge into…" from the menu (the second route is also the keyboard one). A
   confirmation shows what the merged entry will hold before anything changes.

What merging does: the names of the second become aliases of the first; gists are combined for the DM to edit; relations are re-pointed
and de-duplicated; evidence is united; and a **tombstone** records that B now means A, so a later session that says "B" resolves to A
instead of making a new entry. Merging must be **undoable**: it is the one action here that destroys structure.

**The disguise case needs more than a merge.** If the DM merges a villain and their disguise, the tale for the players must not learn
it. Two options to decide between: a **"is secretly" link** that keeps both dots and joins them with a DM-only edge (nothing is
destroyed, tales still treat them as two people), or a true merge whose combined entry carries `visibility: dm` until the DM
reveals it. The link is safer; the merge is tidier. Probably both, with the link as the default for a disguise.

## What it would cost

- **A read-only map needs no wire change.** `GET gm/glossary` already returns every entry with its relations, so the graph can be built
  in the client. That part could ship in a patch.
- **Merge, status and flag are new routes and fields**, so they change the wire contract and force a **minor** bump (0.9). The fields
  (`status`, `flagged`) are additive; the merge routes are not.
- **Library:** `d3-force` for layout is small (a few KB) and draws to SVG or canvas; a graph framework such as React Flow is much heavier
  and more than this needs. A few hundred nodes is comfortable; a campaign with thousands would need the filters to cut the picture down.
- **The AI side:** merge suggestions can reuse Recall's embeddings (similar gists) plus the near-miss name check, so no new model.
  "Flag" could feed the ranking, so a flagged entry is always in the prompt package.

## A possible order

1. **Read-only map** from existing data, with focus-on-click and filters. No wire change.
2. **Merge** with the AI's suggestions in the inbox, drag-to-merge, the tombstone and undo. Wire change.
3. **Status and flag**, the right-click menu, and "as of session N". Wire change.

## Open questions (for Andy)

- **Do players get a map?** A table-visible-only version ("people and places the party has met") is attractive, but it is a different
  feature with its own secrecy rules. Probably later and separate.
- **What does flag mean?** Candidates: "keep in the AI's prompts", "needs my attention", or "a secret". They are different features.
- **Defeated, lost, collected:** one `status` with a few values, or separate fields per kind (a foe is defeated, an item is held by a
  player)?
- **Disguises:** the "is secretly" link, a merge that goes DM-only, or both?
- **Place containment:** is "lives at" enough, or should a place have real parents (the mine is in the hills)?
- **When:** with the 0.9 wire change, or as a patch for the read-only map first?

## Decisions (Andy, 2026-12-09)

**Order.** (1) A read-only map in 0.8.x (no wire change). (2) Merge in 0.9.x. (3) Tagging and flagging later in 0.9.x. Every wire change waits for 0.9.

**Answers to the open questions.**

1. **Players get a map too**: read-only and limited. Privacy is a must; the target is 0.9 or later, once there is more data to judge what is safe to show.
2. **Flag** means tagging or highlighting nodes (places and people) of importance so they are easier to find. DM-only.
3. **Status** is one field, multi-select, used mainly as a filter or tag cloud.
4. **Disguise and secret links** are DM-only.
5. **Places are loose or tight, depending on the data and the zoom.** An NPC who owns a shop in Baldur's Gate shows at region zoom as part of a crowd at the city, at city zoom as one of more NPCs, and at district zoom as the shopkeeper. Hover or click shows the details (structured fields plus free Markdown text). So place containment (region, city, district) is needed, and the map's level of detail follows the zoom.
6. **Timing:** wire changes go to 0.9.
