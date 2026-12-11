# Moments in the tale: the beats a table remembers, told inside the story

**Status:** planned for **0.8.4** (Andy, 2026-12-10); **built 2026-12-12 with the choices below, prompts only, not yet read on a real session.** **Roadmap:** [Release plan, 0.8.x](../../../ROADMAP.md#release-plan-08x). **No wire change.** **Related:** [recording and summaries](../../architecture/RECORDING-AND-SUMMARIES.md), [campaign memory and Recall](2026-12-04-0.8.0-campaign-memory-design.md), [memory stress campaign](2026-12-09-memory-stress-campaign-design.md).

## The idea

A session has a few moments the table will still be telling in a year: the natural 20 that saved the party from a wipe, the natural 1 on a task that should have been easy, the wrong spell that healed instead of hurt, a line someone said. Today the scribe's notes hold some of them as loose bullets under "Character moments" and "Memorable quotes", and the tale may use "one or two" of them.

The idea is to **find those moments on purpose and weave them into the session tale and the character tales** (the "hero tales"), so they read as part of the story and not as a list or another data point. Where a moment is a line someone said, it is set as a Markdown blockquote (`>`), so it is easy to notice, and, because tales are already searched in History and Recall, easy to find. They become part of the stories worth reading.

It stays inside the tale on purpose: no new screen, no new record type, nothing for the DM to manage, no protocol change.

## What counts as a moment

Not only words. Kinds, with examples:

- **A turn of fortune:** a natural 20 that saves the day, a natural 1 on an easy win.
- **A mishap or surprise:** the wrong spell that heals rather than hurts, a plan that goes comically right.
- **A line:** a boast, a joke, a last stand, said in character.
- **A feeling or sense:** the table going quiet, the relief after a hard fight. No words to quote, so told in the narrator's voice.

**Often there is none.** A quiet session produces no moments, and the tale must not invent one to fill the space. That is a pass condition, the same as session 7 in the stress test.

## Memory, not a transcript

The words need not be exact. Human memory is not perfect, and a tale that retells a line as the table would remember it is fine. So there is **no verbatim check** (Andy's call): a quote may be set as a blockquote even if it is a faithful paraphrase. What must hold:

1. **Nothing invented.** A moment must come from something that happened in the transcript or the cues. A blockquote from nobody, or a fumble that never occurred, is an `invented` outcome in the stress test.
2. **The right person.** A moment is told about who it happened to, so a character tale gets that player's moments.
3. **Privacy as for every tale.** A player-visible tale draws only on recorded, table-visible speech and events. A moment that rests on a DM-only fact goes only to the DM's brief. Spoken out-of-character chat is not a story moment, and typed `/ooc` and whispers are never read.

## How it could work

```mermaid
flowchart LR
  S[Scribe notes<br/>+ cues + transcript] --> M[Moments step<br/>pick the few, kind and who]
  M --> T[Session tale]
  M --> C[Character tales]
  M --> D[DM brief<br/>incl. DM-only moments]
  T --> I[(Search index<br/>History and Recall)]
  C --> I
```

- A small step after the scribe picks a handful of moments (at most a few a session), each with who, kind and a one-line gist, from the notes and the transcript, and may pick none.
- The tale and character prompts are given only the moments they may use and told to work them into the story, setting a spoken line as a `>` quote with the speaker named.
- **Dice.** The app has no dice (no VTT, a non-goal), so natural 20s and 1s are found from speech ("natural twenty", "I rolled a one") and from the table's reaction. Whether a soundboard press such as Critical hit or Critical fail, which the DM fires, could be a stronger signal is **unchecked**; today only scenes are turned into cues.

## Built (2026-12-12), the choices made

Built on `claude/moments-in-tale` with the cheapest choices, so Andy can read real tales before anything heavier is
considered. Each is easy to change.

- **No new model call.** The scribe already writes "Character moments" and "Memorable quotes"; its prompt now names the
  beats to catch there (a natural 20 or 1 that changed things, a spell or plan that went wrong or right in a surprising
  way, the table falling quiet) and asks whose moment each was. A separate moments step would cost a call per session
  on CPU-only servers and was not needed to try the idea.
- **The tale prompts** (session, chapter, character) ask for the best of those moments woven in as events, never as a
  list: at most 3 in a session tale, 2 in a chapter or character tale (the hero's own only). A spoken line is its own
  paragraph, a `>` quote holding only the words in double quotes, the speaker named in the sentence before; at most 2
  in a session tale and 1 in the others. When the notes hold no moment, none is told. A tale of a sentence or two gets
  no set-apart quote.
- **Nothing else changed.** The existing steps already keep a `>` paragraph whole (checked: the tidy step, the plain
  quotes step, the length cap and the cutting of unsupported sentences), the tale review checks quotes like any other
  sentence, and the desktop and phone apps already style blockquotes.
- **Not done:** soundboard presses as signals (only scenes reach the pipeline), and the stress test's plants for moments
  (the stress fixture is not committed, so they are Andy's to add). If a cut removes the sentence that names a quote's
  speaker, the quote is left without one.

## Left open

- How many moments a session and a character tale should carry, and how to keep weaker local models from padding.
- Whether the moments step is a separate model call or part of the scribe's job (cost on CPU-only servers).
- Whether the soundboard presses are available to the pipeline as events, to tag turns of fortune.
- How the stress test scores it: add plants for a real nat 20 and nat 1 (must appear), a quiet session (must produce none), an invented quote (`invented`) and a DM-secret moment in a player tale (`leaked`).
