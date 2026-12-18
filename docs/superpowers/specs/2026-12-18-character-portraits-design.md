# Character backstories and portraits: design

**Status:** design approved by Andy, 2026-12-18. Nothing built. Starts from the
[idea note](2026-12-16-character-backstories-idea.md); ships in 0.9.3 after
[character state](2026-12-16-character-session-state-design.md).

Lines marked _(my call)_ were not discussed. Please check those.

## Why

A level 5 sorcerer is interesting. A short, otherworldly sorceress with a grudge who likes to watch orcs burn is
something else. The aim is the "how did the bard know _that_?" moment. Storytellers and role-players get a moment to
shine, characters read as gritty, interesting heroes, and players who write little still get to be the star.

## Goals, non-goals, anti-goals

- **Goals:** every character has a portrait, richer the more its player writes; it grows from what the character does;
  the DM gets secrets and hooks without asking.
- **Non-goals:** story fields written in the app, approval of traits, portraits for NPCs, DDB login, the web app.
- **Anti-goals:** a secret reaching a player or a tale; homework for the DM or a player; a player's habits becoming
  their character's; a tale that reads like a character sheet; a failed portrait holding up a tale.

## Approaches

| Approach                            | Trade-off                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| **A. Its own job**                  | An extra model call per character; failures and backstories stay out of other steps |
| B. Part of the campaign memory step | Fewer calls, but secrets sit in the step that feeds Recall and later tales          |
| C. Rebuild from everything          | Self-correcting, but drifts, loses edits and slows down every session               |

**Andy picked A** (2026-12-18).

## Design

```mermaid
flowchart TD
  sync[Sheet sync] -->|story fields changed| read[Portrait job: read the sheet]
  tales[Session processed] --> play[Portrait job: look at play]
  read --> lines[(Portrait lines)]
  read --> hooks[(DM hooks)]
  play --> lines
  lines --> bard[Bard, from then on]
  lines --> ui[Player and DM: read, edit, remove]
  hooks --> brief[DM only: brief and character view]
```

### What is read

From the public sheet: backstory, allies, organisations, enemies, other notes, personality traits, ideals, bonds, flaws, appearance
text and background, plus race, class and the short appearance fields state already parses. **All free text is treated
as secret**, because a secret can sit in any box. The stored copy is never returned by any route. _(my call)_

### The portrait

A short list of separate lines (at most about 8, _my call_), each one behaviour or look: "watches fires long after others
look away". Each line knows where it came from (**sheet**, **play** or **written by hand**), and whether it was edited.

| Rule                                                                      | Why                                  |
| ------------------------------------------------------------------------- | ------------------------------------ |
| A sheet change replaces the sheet lines nobody has edited                 | It follows the backstory as it grows |
| A play trait is a hidden candidate until a second session shows it        | One evening is not a personality     |
| An edited line stays as written                                           | People outrank the model             |
| A removed line is remembered and not suggested again                      | Otherwise it comes back every week   |
| Reprocessing or deleting a recording replaces or withdraws what it showed | Evidence is counted per recording    |

### The two passes

- **Read the sheet:** runs when a sync finds the story fields changed, including a first link, so session 1 already has
  a portrait. Writes sheet lines and the DM hooks (secrets, names, threads, what is new since last time).
- **Look at play:** runs after a session's tales. Input is **the scribe's notes, never a tale**, because the bard is
  allowed to invent. The model says which candidates the notes show again and names new ones; code does the counting.
  Only what the character did counts, not how the player talked. It covers the characters whose players spoke or typed,
  the same ones who get a character tale. _(input: my call)_

Both use the scribe's model. A cloud scribe therefore receives backstories, and the setting that warns about session
content leaving the server says so. _(my call)_

### Keeping secrets in

- The bard only ever gets portrait lines, never the story text or hooks.
- A check in code rejects a model-written line that repeats a name or a run of words found only in the story fields. A
  rejected line is dropped.
- Hooks are never stored in a summary, the Recall index or the memory step's input. The DM brief has them joined on when
  it is displayed, the same way as character state.

### How tales use it

- A character's own tale gets that character's whole portrait.
- The session tale gets **one line each from at most two characters**, picked by code, longest-unfeatured first, so the
  spotlight moves around. It is optional for the bard. _(my call)_
- Chapter tales get none.

### Who sees what

|                 | Own player              | Other players | DM                      |
| --------------- | ----------------------- | ------------- | ----------------------- |
| Portrait lines  | read, edit, remove, add | nothing       | read, edit, remove, add |
| Play candidates | nothing                 | nothing       | nothing                 |
| Hooks           | nothing                 | nothing       | read                    |

In the desktop app: a **Portrait** section on the character view, reachable for unlinked characters too. It says that the
bard uses these lines and that the player can read them.

### Thin and unlinked characters

- A character with no linked sheet still gets play traits, and lines written by hand. _(my call)_
- The DM brief nudges about **at most one** thin backstory a session, and not the same character again for four sessions.
  _(my call)_

## Constraints

- **Patch release:** new REST routes only, gated on `serverAtLeast('0.9.3')`. No change to existing wire types. If that
  turns out to be impossible, portraits move to 0.10.0 and state ships alone.
- Sheet reading needs `DDB_SYNC=1` and a public linked sheet. A private or unreachable sheet keeps the last portrait.
- The sync never waits on the job; the job never holds back a tale or a later session.
- New data goes with the character when it is deleted and travels in campaign backups.
- A CHANGELOG entry and a note in the installing guide on what is read and who sees it.

## Verification

- **First:** fetch real public sheets and confirm where each story field sits. If backstory is missing, stop.
- Unit tests for the parse, the line rules in the table above, the secret check and the spotlight pick.
- A records-job test with a planted secret: it reaches no bard prompt, memory prompt, stored summary, Recall index or
  player route, **on a first run and on a retry**. Store changes also run against Postgres.
- A read-through of real output on the local model with invented backstories, judged by Andy: do tales echo without
  telling, and do play traits belong to the character?

**Known limit:** the code check catches names and copied words, not a secret restated in new words. The player can see
and remove their lines, and the bard never sees the source.

## Left to the builder

Table and migration shape, route names, prompts, how long a run of words counts as copied, how candidates are matched,
and the screen layout.

## Changed while building (2026-12-18)

- A new route, `GET /campaigns/:id/portraits`, lists which characters the reader may open: the roster carries no
  character id, and a patch release may add routes but not fields.
- The appearance box on the sheet counts as private like the rest, so a line copying four of its words is dropped.
- Secret names are matched whatever their case; a word also written in lower case in the backstory is not treated as a
  name.
- A read that yields no usable line leaves the old sheet lines in place.
- The DM's hooks cover the current players' active characters, whether or not they played that session.
- A line also goes when two telling words of one backstory sentence come back in it: a real model retold the past in
  other words. A secret wholly reworded still gets through.
- A sheet with under 150 characters of writing is called thin without asking a model, which otherwise invents.
- **Sheet lines wait to be accepted** (Andy, 2026-12-18), by the player or the DM: a real model retold secrets in words
  no code check catches. This replaces "it just happens" for lines read from a sheet; lines from play and hand-written
  lines need no approval.
