# Character backstories and portraits: idea

**Status:** idea and starting brief (Andy, 2026-12-16). Not designed, nothing built. Separate from
[character state](2026-12-16-character-session-state-design.md), which ships without it.

## Why

A level 5 sorcerer is interesting. A short, otherworldly sorceress with a grudge who likes to watch things (especially
orcs) burn is something else. The aim is the "how did the bard know _that_?" moment, and, over time, players who
develop their characters because they can see it paying off.

Backstory, traits, ideals, bonds, flaws, allies and enemies are all in the public D&D Beyond response we already fetch.
No login is needed (checked 2026-12-16).

## Decided

- **The DM gets the secret.** Leaking or reminding the DM of one is fine and useful: it makes them look like the
  all-knowing god they are meant to be.
- **A player tale gets the echo, never the secret.** Kragmar never speaks of the night his clan burned; the party
  torches a goblin camp; the tale says only that he stood and watched it burn for longer than the others.
- **Sheet material is for flavour and specificity.** It is translated into character, never listed as sheet fields.
- **Hidden details are rare.** One or two in a session, picked for how dramatic they are.
- **Backstory and traits are checked for changes, not read once.** They may not exist in session 1 and will grow.
- **The DM is prompted in ways that encourage players to expand them.** Some players arrive at Session 0 with a novel;
  others have the basics and need encouragement. Seeing their character come out in a tale, or a DM hook that seems
  tailored to them, is the encouragement. This matters most for new players and for metagamers.

## Shape, as discussed

```mermaid
flowchart TD
  sync[Sheet sync] --> changed{Backstory or traits<br/>changed?}
  changed -->|no| keep[Keep the current portrait]
  changed -->|yes| scribe[Scribe re-reads them]
  scribe --> dm[DM brief<br/>secrets, hooks, what is new]
  scribe --> portrait[Player-safe portrait<br/>mannerisms, what draws their eye,<br/>what makes them go quiet]
  portrait --> bard[Bard: player tales]
```

- **The bard never receives the backstory**, only the portrait. A small model asked to be subtle about a secret it can
  see will not be. This is the same reasoning as keeping HP numbers out of its input.
- **The portrait is rewritten only when the source changes**, which is cheaper and keeps a character sounding like
  themselves between session 12 and session 30.
- **What the DM might see:** "Liath added a sister to her backstory since last session", "Kragmar's enemy is the
  Cinderlord and you are heading into the Ashlands", "Mira has two lines of backstory: an NPC who recognises her might
  draw some more out."

## Open for the design

- How a secret is told apart from a public fact, and whether a player can mark text either way.
- Who else can read a character's own tale, and whether that changes what may go in it.
- How often a thin backstory is mentioned to the DM, so it stays a suggestion and never becomes nagging or homework.
- Characters with no linked sheet: whether the same fields can be written in the app.
- How the portrait and any stored text interact with campaign memory and Recall, the two paths that could carry a
  secret into a later tale.
