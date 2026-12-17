# Lore Import review in five stages (design)

**Written 2026-12-17 from a conversation with Andy after 0.9.1 shipped. Step 1 is built (0.9.2, [plan](../plans/2026-12-17-0.9.2-lore-review-stages.md)); step 2 is not.** One change from the text below: the summary in the Builds list needs new fields on `LoreBuildEntry`, so it moved from step 1 to step 2. "Andy" below marks what he asked for
or decided; "proposed" is mine and open to change. Follows [Lore Import](2026-12-15-0.9.0-lore-import-design.md),
[the web screens](2026-12-17-lore-import-web-design.md) and [archive and email](2026-12-17-lore-archive-and-email-design.md).

## Why

Lore Import works, but the review feels "blah": both underwhelming and overwhelming (Andy, 2026-12-17). Three causes:

1. **It is a queue, not a picture.** One flat list of unrelated cards. The DM never sees what the campaign will look like
   afterwards, so each card is a small judgement with no payoff. It only comes together when the finished handouts and loot
   appear.
2. **Every card costs the same effort.** A glossary line and a player-facing whisper get the same weight, and there are too
   many of them.
3. **Import does not know what the campaign already holds.** Memory entries are proposed without being reconciled against
   existing ones, so the DM does the reconciling by hand. The glossary is the worst case.

Also: "Skip" reads as "not now". The words should be **Accept / Decline**.

## Goals

- Review in five stages, **Notes → Memory → Handouts → Loot → Whispers**, each shown the way its content is best judged.
  The order runs from DM-only and safe to player-facing, and from names (memory) to the things that use them.
- The DM always knows **what is being proposed to change**, most of all in Notes.
- The AI is trusted to do the obvious work itself; the DM judges only the uncertain and the player-facing.
- Short items (loot, whispers) are decided in a batch, not one at a time.
- A finished review ends with a plain summary of what changed, kept in the Builds list.

## Non-goals

- A new AI pipeline or a different model. Quality of the suggestions is a separate problem (the MCP bridge is the
  larger answer there). This is about the review.
- Where this sits next to the MCP bridge: **Lore Import** is "I have some content and do not want to break it into parts or
  type for hours". The **bridge** is "the campaign is mostly there; polish it, fix it up and check the handouts, notes, loot
  and memory". Some DMs will skip Lore Import for the bridge alone. The bridge's questions and uncertainties are settled in
  the chat itself, so it gets no review screen (Andy: an extra approval layer would annoy people).
- Changing what is DM-only: nothing is shared with a player, no whisper is sent and no loot is dropped by accepting.
  Accepted handouts, loot and whispers stay prepared and hidden.
- Whole-document rewriting by the AI (see Notes).

## Anti-goals

- A review that is quicker because it hides what it did. Anything applied automatically is listed in the build's entry in the
  Builds list. It is **not** undoable: Andy decided Undo adds nothing for memory that is meant to be "a bit better than our
  memories" (2026-12-17).
- An approval step for anything but Lore Import's own suggestions. The MCP bridge adds no review layer of its own.
- Five unrelated screens. The five share one engine and one set of words.

## What exists today (read 2026-12-17)

- `LoreItemBody` (`shared/src/types/lore.ts`) has kinds `notes` (per **section**, with `before`/`after`), `memory`,
  `contradiction`, `handout`, `loot`, and `whisper`, which is declared but "produced from 0.9.2".
- `LoreAnswer` is `accept` (with an optional `pick` for contradictions) or `skip`. On the server `skip` settles the item for
  good (`settleItem(..., 'skipped')`), so it already means Decline. Only the word is wrong.
- `LoreReview` (`backend/src/lib/lore/loreReview.ts`) writes an accepted card through the same notes and glossary services the
  DM uses by hand, one answer at a time per campaign. Whispers return "cannot be accepted yet".
- Notes cards carry an `outOfDate` flag when the DM changed the section after the build.
- Cards are `NotesCard`, `MemoryCard`, `HandoutCard`, `LootCard`, `ContradictionCard` in a single `ReviewList` (desktop) and the
  matching web screen.

## Approaches

|                | Idea                                                                      | Trade-off                                                                                                             |
| -------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A              | Keep one list; add grouping, counts and Accept all                        | Smallest change, but still one visual for five different jobs. Does not answer "what is changing" in Notes.           |
| **B (chosen)** | **One engine, five review surfaces: a stepper, then a renderer per kind** | One data model and one set of verbs; the work is mostly UI. Notes diff and memory auto-apply are the two real pieces. |
| C              | Separate pipelines and routes per stage                                   | Most flexible, most code, and five things to keep consistent. Not justified at this scale.                            |

## The design

```mermaid
flowchart LR
  B[Build finished] --> S[Stepper: Notes 1 · Memory 5 · Handouts 4 · Loot 6 · Whispers 3]
  S --> N[Notes: stacked diff]
  N --> M[Memory: confident updated, unsure asked]
  M --> H[Handouts: cards]
  H --> L[Loot: batch]
  L --> W[Whispers: batch + recipient]
  W --> D[Done: summary kept in Builds list]
```

### Shared behaviour

- A **stepper** across the top, one pill per stage with the number still waiting. Empty stages are hidden. The DM can jump
  between stages; they are ordered, not locked.
- Three verbs everywhere: **Accept**, **Edit** (then Accept), **Decline**. Leaving something alone leaves it pending ("later"
  needs no button). Declined suggestions are remembered so a rebuild does not bring them back (the fingerprint rule already
  does this for repeated suggestions).
- Each stage has **Accept all** where it makes sense (Memory questions, Handouts, Loot, Whispers; never Notes).
- The last step is a **Done** summary: "Notes: 3 changes · Memory: 14 added, 3 changed · Handouts: 2 · Loot: 4 · Whispers: 3".
  It lives **in the build's entry in the Builds list and nowhere else** (Andy): once the content is in use it has no
  relevance. It is also the "picture" that is missing today.
- On a phone the same stages stack; the Notes diff is stacked (not side by side) for that reason.

### 1. Notes: stacked diff of the whole document

Andy: shown like a VS Code merge review, but as the **entire note** (that is how notes work in the system), with old and
new stacked and a coloured background, scrolling from change to change.

- The note is shown whole. Unchanged text is plain and dimmed; each change is a **hunk**: removed lines on a red background,
  added lines on green, directly above and below each other.
- Each hunk has **Accept / Edit / Decline**. Edit turns the green text into an editor; Accept applies what is there.
- **Large chunks are one decision** (Andy): "less is more", and splitting one change lets part of it be skipped and breaks
  the flow. A whole new section is a single hunk. Changes close together in a section (a few unchanged lines apart) are
  joined into one hunk. Hunks are never split by paragraph.
- Long runs of unchanged text **collapse** to "N unchanged lines" and open with a tap, so a long note is not a long scroll,
  on a phone least of all.
- A small "next change" control (and the stepper count) moves between hunks. A toggle shows the result rendered as Markdown.
- **The AI proposes edits to sections; we build the document.** The AI never returns the whole note. We splice its section
  text into the existing note ourselves and compute the diff ourselves, so every unchanged byte stays identical and a small
  local model cannot silently drop a paragraph. This keeps today's section model (`LoreSection`) as the unit the AI works in,
  and turns the section's `before`/`after` into finer hunks for display.
- If the DM edits the note while the review is open, the review re-diffs against the new text; hunks that no longer apply are
  marked out of date, as `outOfDate` does today per section.
- Guard: a proposal that would delete more than a set share of a section is shown with a warning on the hunk.

### 2. Memory: confident is updated, unsure is asked

Andy: this memory is only for the bard and the DM's notes. If the AI is confident, update it; if confidence is low, ask the
DM. Undo is not needed: the system is meant to be a bit better than our memories, and it is a game.

- Before showing anything, each proposed entry is **matched against the existing glossary** (name and aliases, then the
  similarity search Recall already has). Outcomes: **new** (nothing close), **same as an existing entry** (update it), or
  **unsure**.
- **Confident new entries are added and confident matches update the existing entry** (adding aliases and facts, never
  removing the DM's own text). The stage reports one line, "Added 14, changed 3, 5 to check", and the full list sits in the
  build's entry in the Builds list.
- Only the unsure ones are asked: a card showing the existing entry and the proposed one together, with **Same (update it)**,
  **Different (add as new)**, **Decline**.
- Updating an entry is the same write the DM's own glossary edit does, so this does **not** wait for the memory merge feature
  on the roadmap (merging two existing entries is a different job).
- The confidence threshold is a server constant at first, set cautiously and tuned on real builds.

### 3. Handouts: here are some we could add

- A scroll of cards, each shown as the player would see it (title, body, picture), with Accept / Edit / Decline. Accepting makes
  a prepared handout, hidden until the DM shares it.
- **Anything that already exists is dropped when the build runs**, never shown. Today only repeated suggestions are caught;
  this adds a match against existing handouts by title and a similarity check on the body.
- The existing filter for DM-only guidance, glossary, items and per-character whispers stays (0.9.1).

### 4. Loot: one screen, tick and go

- A single list of rows: tick box, name, quantity, a line of description. Click a field to edit it in place. **Accept ticked** at the bottom;
  unticked rows are declined.
- Accepted loot goes to the DM's shelf as prepared loot (as today). Existing shelf items with the same name are dropped at
  build time (only the shelf: loot already dropped can be found again). For text handouts the match is on the words, not
  the title alone.

### 5. Whispers: the same, with who gets it

- Same batch list as loot (they are short), each row with the text and a **recipient picker**, pre-filled from the AI's guess
  (`recipientName`) and matched to a real player or character; unmatched stays empty and blocks Accept for that row only.
  "Set all to…" for runs of the same recipient.
- Accepted whispers become **prepared whispers** (0.9.0), hidden and unsent.
- This is the first time the `whisper` kind is produced, so it needs the build step and the accept path (today
  "cannot be accepted yet") as well as the screen.

## Wire and release (proposed; to confirm)

CLAUDE.md §17a: a patch may add REST routes and nothing else; anything else in `shared/` is a minor bump with `PROTOCOL_VERSION`.

- **Relabel only (Accept / Decline):** no wire change. The wire keeps `skip`; the UI calls it Decline.
- **Edit before accept, hunk-level answers, and the unsure-memory choices (with the matched entry on the item)** need new answer
  shapes in `LoreAnswer` and new fields on items: a wire change, so a minor release. Auto-applying confident memory needs
  no new shape (it happens when the build ends).
- **Whisper accept** reuses the prepared-whisper route from 0.9.0; the item kind is already declared.

Andy asked for this work to **start 0.9.2**, which is a patch. The two steps below are ordered so step 1 fits a patch and
step 2 is where it may not (Andy chose step 1 only for 0.9.2).

| Step | Contains                                                                                                                                                                                                                                 | Release                                                                  |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1    | Stepper and Done summary; batch Loot and Whispers (produce whispers); Handouts as cards with dedupe against existing; Accept/Decline words; Notes shown as a stacked diff of the existing section changes (display only, no new answers) | A patch, if every route stays REST-only; otherwise folded into the minor |
| 2    | Notes hunk-level Accept/Edit/Decline; Edit on every card; Memory matching, auto-update and the unsure cards                                                                                                                              | Wire change: see open question 1                                         |

## Tests

Lore tests live beside the existing ones (`ai/test/lib/lore`, `backend/test/lib/lore`, `panels-ui/test/components/lore`, web
`LoreScreen`). The ones that pin the risky parts:

- Notes: splicing a section leaves all other text byte-identical; a hunk's Accept applies only that hunk; an edited note
  re-diffs and marks stale hunks; a proposal that drops most of a section is flagged.
- Memory: a confident match updates the entry and is listed in the build; the DM's own text is never removed; an unsure one is
  asked.
- Handouts and loot: an existing title is never offered again; a declined one does not return after a rebuild.
- Whispers: an unmatched recipient blocks only its row; accepting creates a hidden, unsent prepared whisper.
- Stepper: empty stages are hidden; counts fall as items are answered; the Builds list shows what changed.
- Notes: nearby changes join into one hunk, a new section is one hunk, and long unchanged runs collapse.

## Decided (Andy, 2026-12-17)

1. Memory is only for the bard and the DM's notes. Confident: update it. Unsure: ask. No Undo.
2. Large chunks are one decision; never split a change.
3. The summary lives in the Builds list only.
4. The MCP bridge is for polishing and validating what exists (handouts, notes, loot, memory) and settles its uncertainties in
   chat. No second approval layer; cloud models can hold the whole campaign. Lore Import stays the quick way in.
5. Collapse unchanged sections as the DM scrolls.

## Open questions

1. ~~Release shape.~~ **Decided (Andy, 2026-12-17): 0.9.2 holds step 1 only.** Step 2 waits for the next minor release
   (protocol bump). Step 1 must therefore add no shared types and no new answer shapes; if building it shows that it needs
   one, stop and raise it rather than widening the patch.
2. **The bridge's "stays hidden" rule.** The bridge idea says AI-made handouts and loot stay unshared until the DM shares them.
   That is about players seeing them, not an approval queue, so it does not conflict with decision 4, but confirm when the
   bridge is designed.

## What is left to the builder

Colours and exact layout of the diff, the match threshold, the wording of the Done summary, and the order of work inside each
step. Follow the existing look of the Lore screens and the light/dark rule.
