# Content portability, premade loot and an AI bridge for the DM (idea)

**Captured 2026-12-15 (Andy), before the 0.8.5 lore import build. Designed 2026-12-16: see the [one-shot tools](2026-12-16-0.9.x-one-shot-tools-design.md) (premade loot) and the [portability and bridge design](2026-12-16-0.9.x-portability-and-bridge-design.md); this note is kept for its history. Nothing built.** Each part needs its own
design conversation. "Asked for" below is Andy's; "proposed" is not decided.

## 1. Content export and import

**Asked for**

- Operators **and DMs** can export and import a campaign's content: handouts, loot, campaign settings and lore, campaign
  memory, and the tales and story.
- **Never audio or transcripts.** The point is portability and capture of content, not backup.
- Some exports are **one-way**: the DM takes the campaign's story out for a journal or other content.
- This is separate from the operator's backup and restore, which stays as it is
  ([CAMPAIGN-EXPORT.md](../../architecture/CAMPAIGN-EXPORT.md): `.vttcampaign` carries transcripts and chat, whispers
  included, and has no in-app route).

**Proposed**

- Two outputs from one filtered selection: a **portable** file that imports again, and a **readable** one (Markdown,
  handout pictures) that does not. The readable one is the parked "readable campaign export" from 2026-12-09, with its
  players' and DM's editions. The AI-written storybook stays a separate, unscheduled idea.
- Settle the portable format **with Lore Import**: its template and this export's memory and
  lore should be the same format, so one reads what the other writes.

## 2. Premade loot

**Asked for:** the DM prepares loot ahead of time and drops it later, as well as dropping it on the spot as today.

Today `loot_items` only holds dropped loot (`dropped_at` is required). Handouts already have this: a new one is visible
to the DM alone until shared.

## 3. An AI bridge for the DM (MCP)

**Asked for**

- The DM connects their own AI to help create content, analyse, record data, review the story and think about what is
  next. It is a **DM helper only**.
- **Off by default**; the operator must turn it on.

| Data                 | The AI may                |
| -------------------- | ------------------------- |
| handouts, loot       | read, create, change      |
| DM notes             | read and write (see open) |
| memory review        | read, accept, decline     |
| tales and story      | read only                 |
| chat, history, audio | nothing                   |
| everything else      | read only, at most        |

**Proposed**

- A route on the backend (no extra service), with a token per DM and per campaign that the DM can revoke, and every
  write logged.
- What the AI creates stays **hidden**: it never shares a handout or drops loot. The DM does that.
- Whispers, private audio, transcripts and Recall's transcript passages are never reachable, Recall included.
- Connecting a cloud AI sends campaign content off the server, so the switch says so where the operator turns it on, and
  the DM sees it too (CLAUDE.md principle 2).
- When designed, add it to CLAUDE.md §8.7 (optional integrations).

## Open questions

1. Does "history" mean only transcripts and the session list, with tales still readable through their own tool?
2. Can the AI change the DM's Notes, or only add to them? Are the scribe's notes and the DM brief readable?
3. Which AIs must work: ones running on the DM's PC, or also cloud connectors, which need public HTTPS and a sign-in
   (OAuth) rather than a pasted token?
4. Should players be told when a campaign has an AI connected?
5. "Campaign settings": which ones travel (name, blurb, storyteller, recording options)?
6. Does importing into a campaign that already has content merge, or only fill a new one?

## Where it fits (proposed)

| Release | Adds                                                                                                                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0.9.0   | [Lore Import](2026-12-15-0.9.0-lore-import-design.md), whose template is the portable format; protocol 7 covering all of this; welcome whisper and handout reads; premade loot |
| 0.9.x   | the memory items already planned                                                                                                                                               |
| 0.9.x   | then content export and import                                                                                                                                                 |
| 0.9.x   | then the AI bridge, last: it relies on premade loot, memory review and stable content shapes                                                                                   |

The wire rows go in protocol 7 so the later 0.9.x releases are patches, as 0.8.x was on protocol 6. Anything left out of
that freeze waits for protocol 8.
