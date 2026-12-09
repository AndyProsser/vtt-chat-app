# GM Assistant: an optional adapter, and ideas from how it analyses a session

**Status:** idea, not designed or scheduled. Direction chosen by Andy, 2026-12-10 (see Decisions). **Roadmap:** [Future ideas](../../../ROADMAP.md#future-ideas). **Related:** [campaign memory and Recall](2026-12-04-0.8.0-campaign-memory-design.md), [recording and summaries](../../architecture/RECORDING-AND-SUMMARIES.md).

**Source and its limits.** The [GM Assistant API docs](https://gmassistant.app/docs/api/quick-start/): quick start, conventions, speaker labels, Smart Edit, uploading audio, and the first ~40,000 characters of the OpenAPI spec (`backend.gmassistant.app/v1/openapi.yaml`). Not read: the API reference (404), the last ~68,000 characters of the spec, pricing. Whether it outputs loot, quests or a timeline is **unconfirmed**; the readable schema has none.

## What it is

A hosted service that turns a session recording into notes. Its API (bearer key, server-side only) lists campaigns and creates an **analysis** per session: an asynchronous job (`202`, then poll) whose result is an immutable snapshot. Modes: `comprehensive`, a cheaper `brief`, and a free `test` that returns a fixed sample. Audio up to 4 GB and 10 hours.

## Decisions (Andy, 2026-12-10)

1. **Memorable moments are wanted** in our own system (Part 2). Everything else in Part 2 is already covered by what we have.
2. **GM Assistant is strictly opt-in**, as a processing backend for **very low-end hardware** (a Raspberry Pi, see [the Pi 5 server idea](../../../ROADMAP.md#a-raspberry-pi-5-server)): the server bundles a session's shared audio, sends it to GM Assistant, and **ingests the results** into our records and memory. This is both directions of Part 1, as one flow, not two features.
3. Because content leaves the server, it needs an explicit operator setting and is shown in the UI (section 8.4); whispers and private audio are never sent.

## Part 1: as an integration

An **opt-in adapter**, off by default, never load-bearing (guiding principle 2). Two possible directions:

| Direction                                      | What it would do                                                                                          | Catch                                                                                                                                                                                                       |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Our recording out to them as a second analysis | Send a session's shared audio for their analysis, show it beside ours                                     | Session content leaves the server: explicit operator setting, said in the UI (section 8.4). Whispers and private audio are never sent. They delete the voice data after labelling, so it is not an archive. |
| Their notes in to us                           | Pull a finished analysis (summary, NPCs, locations, items) into a campaign as lore, with preview and tick | Overlaps the lore import planned for 0.8.4; may be the same screen                                                                                                                                          |

The key lives on the server, never in the apps. **Superseded by decision 2:** for a low-end server both directions are one flow (send the bundle, poll the analysis, ingest the result); the ingest half can reuse 0.8.4's preview-and-tick screen. Open: how their NPCs, locations, items and scenes map to our glossary kinds, and what to do with their audio-only analysis when our own pipeline is unavailable.

## Part 2: ideas for our own pipeline

| Their idea                                                                                   | Ours today                           | Possible use                                                                                                                                  |
| -------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Scenes** with title, description and key events                                            | Chapters and markers, tales as prose | Key events on each chapter, to anchor summaries and Recall                                                                                    |
| **Memorable moments**: type, speaker, context, a verbatim flag                               | Per-speaker tracks, passages         | Quotable moments in Recall, with who said it (we know from the track)                                                                         |
| **Recap styles** as an open set                                                              | Five storytellers                    | Let the DM pick a recap style per session, not only one storyteller                                                                           |
| **Brief and comprehensive** modes                                                            | One pass                             | A cheap brief for the local CPU fallback and a quick recap                                                                                    |
| **Smart Edit**: a plain-language correction, applied across all fields, reviewed, then saved | Suggested updates for memory         | A DM types "Ola is Orla" and sees the proposed changes to memory before they apply. Their limits: 1,000 characters, 6 changes per instruction |
| **Speaker labels**: pause until the DM names unlabelled voices                               | Not needed (per-speaker tracks)      | Only for a single-recording lore import (0.8.4)                                                                                               |

## Open

- Memorable moments: where they live (a passage kind in the index, or a new record), and whether the local pipeline can produce them without a GPU.
- Whether the full spec reveals loot, quest or timeline outputs (read the rest before deciding).
