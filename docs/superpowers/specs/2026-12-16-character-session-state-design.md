# Character state at the start and end of a session

**Status:** design approved by Andy, 2026-12-16. Nothing built; no implementation plan yet.

## Why

The audio tells us what happened but is poor at where everyone ended up: "he's poisoned and on 4 HP" is often never
said out loud. A linked D&D Beyond sheet probably already holds it, in the public response we fetch today. Reading it
when a recording starts and stops gives the summaries that state, and what changed between sessions ("level 6 now,
healed, no longer poisoned").

## Goals, non-goals, anti-goals

- **Goals:** exact state for the DM (scribe's notes and DM brief); a story-shaped hint the tale _may_ use.
- **Non-goals:** the DDB Game Log, any DDB login or cookie, monster or token conditions, live HP or condition badges,
  polling during a session, inventory or loot matching, backstories and traits (they hold secrets and need their own
  design), stats, feats, XP, alignment.
- **Anti-goals:** a stat or a number from a sheet appearing in a tale. Start or stop of a recording waiting on, or
  failing because of, D&D Beyond. New work for the DM.

## Approaches

|       | Approach                                                         | Trade-off                                                              |
| ----- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| A     | Put the numbers in the notes, tell the bard not to say them      | Least code; a small model will leak them                               |
| **B** | **Keep the state separate and word it in code, once per reader** | **A small mapping function and a table; the bard never sees a number** |
| C     | Scribe and brief only                                            | No leak risk; loses the best case, where nobody said it aloud          |

**Andy picked B** (2026-12-16): scribe and DM brief only, and the tale picks it up if it fits the story. "If Thrain is
on 4 of 48 HP, then the bard should only mention that Thrain looks like he's been through hell."

## Design

```mermaid
flowchart TD
  start[Recording starts] -->|fire and forget| snap[Sync linked active characters<br/>save snapshot]
  stop[Recording stops] -->|fire and forget, no delay| snap
  snap --> db[(character snapshots<br/>per recording, start / end)]
  db --> diff[Compare: last session's end,<br/>this start, this end]
  diff --> exact[Exact wording<br/>4/48 HP, poisoned]
  diff --> story[Story wording, no digits<br/>battered, sick with poison]
  exact --> notes[Scribe's notes view<br/>joined on for the DM]
  exact --> brief[DM brief<br/>appended after it is written]
  story --> bard[Session and character tales<br/>optional hint in the prompt]
```

- **Parse** `conditions`, `removedHitPoints`, `temporaryHitPoints` and `deathSaves` in `ddb/`, plus what has been spent
  (`actions.*.limitedUse`, `spellSlots`, `pactMagic`, `classes[].hitDiceUsed`), `inspiration`, and the appearance fields
  `gender`, `height`, `hair`, `eyes` and `skin` (added 2026-12-16, Andy).
- **Snapshot** level, current/max/temp HP, conditions, death saves, spent resources, inspiration and appearance for each
  linked character, in a new table keyed by
  recording, character and `start`/`end`, deleted with the recording. Pause and resume take none. A reprocess uses the
  stored snapshots and never re-reads the sheet.
- **Report only what says something:** a change, or a non-default value. A full-health, unchanged character produces no
  line, because many players track HP on paper.
- **Story wording** comes from a pure function: HP bands (hurt / battered / barely standing / down), conditions as
  phrases, a level-up as "seems more capable than when last seen". No digits, no "HP", no "level". A character's tale
  gets only that character's line. Chapter tales get none, since end state is wrong for an earlier chapter.
- **Who gets which:** limited uses and spell slots go to the scribe and brief exactly (`used 3/3 rages`) and to the bard
  as story ("had nothing left to give"). Hit dice and inspiration go to the scribe and brief only.
- **Appearance goes to the bard as the player wrote it** (session tales, and that character's own tale), for pronouns and
  description. It is not state: it is not diffed, and the no-digits rule does not apply to it (a height is fine). It is
  player-written text, so the prompt treats it as description and never as instructions.
- **The prompt** marks the hint as optional, and says the transcript wins where the two disagree.

### Where the numbers must not go

Three paths would carry them back to the bard, so exact wording is **never** part of:

1. **The stored `notes` summary.** A retry reads it back in as the bard's input. The DM's view joins the state on
   when it is displayed.
2. **Recall's index of the notes**, which is `table` visibility, and opened passages are offered to the memory step.
3. **The memory step's input**, because memory feeds later sessions' tales. The same applies to the section appended
   to the brief if anything later starts reading the brief.

## Constraints

- Only runs with `DDB_SYNC=1` and a linked, public sheet. Otherwise summaries are exactly as they are today.
- A missing snapshot (private sheet, DDB down, server restarted) means no lines for that character, nothing more.
- No change to the client/server wire contract is intended. If the DM's view needs a new field rather than composed
  text, that makes it a MINOR bump; prefer composed text.

## Verification

- **First, before anything else is built:** fetch a real public sheet with damage, a condition and a failed death save
  set, and confirm the four fields are present. If they are not, stop.
- Unit tests for the parse, the diff and both wordings, including "no digits in story wording".
- A records-job test that asserts no exact line reaches a bard prompt or the memory prompt, **on a first run and on a
  retry**. Store changes also run against Postgres.

### Checked against a real sheet, 2026-12-16

Public character 174160154 (Barbarian 5), no login. **The first task passed.**

- `conditions` is a list of `{ id, level }` with numeric ids (1, 3, 6 here), so the parser needs an id-to-name map.
- `removedHitPoints` (45) counts damage taken. Current HP is max minus this, and max is not in the response:
  `parseSheet` already works it out (55 here, so 10/55).
- `temporaryHitPoints` and `deathSaves` (`failCount`, `successCount`, `isStabilized`) are present.
- **Death saves reset when the character is healed.** This one had rolled several and was healed: all read zero. A
  snapshot can say "was dying when we stopped", never "nearly died at some point". The latter stays with the audio.

Re-read minutes later, after Andy set him to 0 HP and rolled two successful saves:

- Changes show up straight away (`dateModified` seconds before the fetch), so a read at stop is not stale.
- `removedHitPoints` 55 of 55, `deathSaves.successCount` 2, `isStabilized` false: dying is readable while it is happening.
- **D&D Beyond did not add Unconscious (id 15) at 0 HP.** "Down" must come from current HP and `deathSaves`, never from
  the conditions list.

A second sheet, 150276899 (Sorcerer 5 with magic items and feat spells), for spent resources:

- **Limited uses live in three places:** `actions.*[].limitedUse` (Sorcery Points 5, Innate Sorcery 2),
  `inventory[].limitedUse` (Wand of Fireballs, 6 of 7 charges used) and `spells.*[].limitedUse` (Misty Step from a feat,
  once per long rest). Read all three. Skip `maxUses: 0` (spells cast on an item's charges, already counted on the item).
- **`spellSlots[].available` is 0 even for a caster; only `used` is real.** The maximum comes from
  `classes[].definition.spellRules.levelSpellSlots[level]` (`[4, 3, 2, ...]` here). Multiclass casters need the combined
  table; until that is built, report slots used without a maximum.
- **Consumables** (`resetType: "Consumable"`, potions and scrolls) are inventory, not a resource: leave them out.
- **Spent means spent this session:** compare start to end. The wand may have sat at 6/7 for weeks, and reporting it as
  non-default would repeat it every session. An item that _ended_ empty is still worth a line.

## Left to the builder

Table and migration shape, HP band thresholds, the exact phrases, and how the notes view composes the state on.

## Changed while building (2026-12-18)

- The DM's exact lines are joined onto the brief only (the notes when there is no brief): both show in one Notes tab,
  so appending to each showed the section twice.
- The session tale is offered only the characters whose player spoke or typed; the DM still sees every linked one.

## Amendment: readings during the recording (2026-12-19)

After a real session: players can rest or level up before the recording is stopped, and a Warlock recovers slots on a
short rest, so two readings can lose or skew the story. The sheet is now also read every 5 minutes while a recording is
open. Longer would be acceptable; the data is flavour.

- Stored as `during` rows in `character_snapshots` (all kept; `start` and `end` stay one each).
- Lowest hit points, passed conditions and hit dice come from the whole series. Spending is the sum of every increase
  in "used" between readings, so a rest does not undo it. "Recovered since" is said when "used" went down.
- Considered and not taken: keeping one rolling summary row per character (smaller, but a change to the wording rules
  could not be reapplied on a reprocess). At 5 players and 4 hours this is about 250 small rows a session.
