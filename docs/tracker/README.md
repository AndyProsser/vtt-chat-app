# The build tracker

The record of how the project was built: the design, the decisions and who made them, and what shipped when. It exists so that [ROADMAP.md](../../ROADMAP.md) can stay a short plan with a one-line summary per stage, without losing the reasoning that used to live in it. Nothing here is a task list.

## Where things are written down

| You want to know                                             | Read                                                                         |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| What was delivered per release, and what is next             | [ROADMAP.md](../../ROADMAP.md)                                               |
| Why a release was built the way it was, and who decided what | the release files below                                                      |
| What is built against what has really run, on which date     | [BUILD-STATUS.md](../BUILD-STATUS.md)                                        |
| What changed for players and operators in each release       | [CHANGELOG.md](../../CHANGELOG.md)                                           |
| How a part of the system works today                         | [docs/architecture/](../architecture/) and the [guides](../guides/README.md) |
| How end-to-end testing works                                 | [QUALITY-VALIDATION.md](../architecture/QUALITY-VALIDATION.md)               |
| The previous (browser-overlay) design                        | [docs/archive/](../archive/README.md)                                        |

## The release files

Each is a section of the roadmap (written when the work was organised in numbered stages), moved here **verbatim on 2026-11-21**, so its wording, dates and "decided by Andy" notes are as they were written. Where a later decision changed something, the stage file says so in place; the current design is in `docs/architecture/`.

| File                                                                               | Covers                                                                                                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [PROGRESS-LOG-2026-11.md](PROGRESS-LOG-2026-11.md)                                 | The roadmap's "where we are" narrative to 2026-11-18: build queues, stock-takes, the 0.4 to 0.5 releases                                                                        |
| [0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md](0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md) | Foundations, state and resilience, audio spike, server core, deployment, tray client, records, table features, web app, operations                                              |
| [0.5-HARDENING.md](0.5-HARDENING.md)                                               | Hardening and production readiness (0.5.1 to 0.5.3)                                                                                                                             |
| [0.5-INTEGRATIONS-AND-LOOT.md](0.5-INTEGRATIONS-AND-LOOT.md)                       | Optional integrations, and the loot and chat-history spec                                                                                                                       |
| [0.6.0-PROTOCOL-4.md](0.6.0-PROTOCOL-4.md)                                         | Protocol 4 (0.6.0), verification (0.6.1), DM Notes spec                                                                                                                         |
| [0.6.2-STORYTELLING.md](0.6.2-STORYTELLING.md)                                     | The AI roles, personas, campaign memory, the Claude and OpenAI connectors                                                                                                       |
| [0.6-QUALITY-VALIDATION.md](0.6-QUALITY-VALIDATION.md)                             | The end-to-end validation: the demo campaign, its runs, the manual sweep (closed 2026-11-24)                                                                                    |
| [0.6.3-TO-0.7.1-ROADMAP-DETAIL.md](0.6.3-TO-0.7.1-ROADMAP-DETAIL.md)               | The roadmap's long notes for quality validation, the 0.6.3 to 0.6.7 polish and protocol 5, and the original wording of the stages still to do (cut from the roadmap 2026-12-03) |
| [0.7-PROTOCOL-5.md](0.7-PROTOCOL-5.md)                                             | Protocol 5: 0.7.0 to 0.7.2, closed 2026-12-04, and the 0.7.x patch list that was dropped                                                                                        |
| [0.8-PROTOCOL-6.md](0.8-PROTOCOL-6.md)                                             | Protocol 6: 0.8.0 to 0.8.5, closed 2026-12-15: Recall, campaign memory, the memory stress test, titles and the faster search model                                              |
| [0.9.1-LORE-IMPORT.md](0.9.1-LORE-IMPORT.md)                                       | Lore Import (0.9.1): what it is, how it works, what was built, decisions, and what is not yet verified                                                                          |

## Completed plans and specs

Implementation plans and design specs written while building, kept once the work shipped. The checkboxes in the plans were never ticked as the work went; the work is built (see the release files and [BUILD-STATUS.md](../BUILD-STATUS.md)). New plans and specs are written under `docs/superpowers/` while the work is open, and **moved here when it ships**.

| Date       | Plan                                                                                           | Spec                                                                                                       | Built as          |
| ---------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------- |
| 2026-11-08 | [Main window](plans/2026-11-08-main-window.md)                                                 | [Main window design](specs/2026-11-08-main-window-design.md)                                               | The tray client   |
| 2026-11-11 | [App sign-in](plans/2026-11-11-app-sign-in.md)                                                 |                                                                                                            | 0.4, protocol 2   |
| 2026-11-15 | [Campaign details](plans/2026-11-15-campaign-details.md)                                       | [Email and invites design](specs/2026-11-15-email-and-invites-design.md)                                   | 0.4.x             |
| 2026-11-15 | [Email links](plans/2026-11-15-email-links.md)                                                 | (same)                                                                                                     | 0.4.x             |
| 2026-11-15 | [Invite page](plans/2026-11-15-invite-page.md)                                                 | (same)                                                                                                     | 0.4.x             |
| 2026-11-16 |                                                                                                | [Starter sounds design](specs/2026-11-16-starter-sounds-design.md)                                         | 0.5.x             |
| 2026-11-17 | [Loot and chat history](plans/2026-11-17-loot-and-chat-history.md)                             |                                                                                                            | 0.5.x and 0.6.0   |
| 2026-11-23 | [Chunking long sessions](plans/2026-11-23-chunking-long-sessions.md)                           |                                                                                                            | 0.6.3             |
| 2026-11-24 | [AI context tuning](plans/2026-11-24-ai-context-tuning.md)                                     | [AI context tuning design](specs/2026-11-24-ai-context-tuning-design.md)                                   | 0.6.3             |
| 2026-11-24 | [Typography and icons](plans/2026-11-24-typography-and-icons.md)                               |                                                                                                            | 0.6.3 and 0.6.4   |
| 2026-11-26 | [Adaptive audio-pipeline concurrency](plans/2026-11-26-adaptive-audio-pipeline-concurrency.md) | [Concurrency design](specs/2026-11-26-adaptive-audio-pipeline-concurrency-design.md)                       | 0.6.5             |
| 2026-11-26 | [Pipeline reliability, interim fix](plans/2026-11-26-ai-pipeline-reliability-interim-fix.md)   | [Reliability design](specs/2026-11-26-ai-pipeline-reliability-design.md)                                   | 0.6.5             |
| 2026-12-01 | [Phone menu and table switcher](plans/2026-12-01-phone-menu-and-table-switcher.md)             | [Phone menu design](specs/2026-12-01-phone-menu-and-table-switcher-design.md)                              | 0.6.7             |
| 2026-12-02 | [Protocol 5, 0.7.0](plans/2026-12-02-protocol-5-070.md)                                        | [Protocol 5 wire inventory](specs/2026-12-02-protocol-5-wire-inventory.md) (the 0.7.2 rows are still open) | 0.7.0, protocol 5 |
| 2026-12-03 | [0.7.1 handouts and history](plans/2026-12-03-0.7.1-handouts-and-history.md)                   | [Handouts and history design](specs/2026-12-03-0.7.1-handouts-and-history-design.md)                       | 0.7.1             |
| 2026-12-04 | [Contract and Recall](plans/2026-12-04-0.8.0-contract-and-recall-plan.md)                      | [Campaign memory design](specs/2026-12-04-0.8.0-campaign-memory-design.md)                                 | 0.8.0             |
| 2026-12-04 | [Recall spike](plans/2026-12-04-0.8.0-recall-spike-plan.md)                                    | [Protocol 6 wire inventory](specs/2026-12-04-protocol-6-wire-inventory.md)                                 | thrown away       |
| 2026-12-08 | [0.8.1 end of session](plans/2026-12-08-0.8.1-end-of-session-plan.md)                          | [End of session design](specs/2026-12-08-0.8.1-end-of-session-design.md)                                   | 0.8.1             |
| 2026-12-09 | [Memory grows, five phases](plans/2026-12-09-0.8.2-memory-grows-phases.md)                     |                                                                                                            | 0.8.2             |
| 2026-12-09 | [Phase 1, one search](plans/2026-12-09-0.8.2-phase-1-one-search.md)                            |                                                                                                            | 0.8.2             |
| 2026-12-09 | [Phase 2, usage counters](plans/2026-12-09-0.8.2-phase-2-usage-counters.md)                    |                                                                                                            | 0.8.2             |
| 2026-12-09 | [Phase 3, memory learns](plans/2026-12-09-0.8.2-phase-3-memory-learns.md)                      |                                                                                                            | 0.8.2             |
| 2026-12-09 | [Phase 4, memory feeds the AI](plans/2026-12-09-0.8.2-phase-4-memory-feeds-the-ai.md)          |                                                                                                            | 0.8.2             |
| 2026-12-09 | [Phase 5, what the DM sees](plans/2026-12-09-0.8.2-phase-5-what-the-dm-sees.md)                |                                                                                                            | 0.8.2             |
| 2026-12-10 | [AI quality](plans/2026-12-10-0.8.3-ai-quality.md)                                             | [AI quality design](specs/2026-12-10-0.8.3-ai-quality-design.md)                                           | 0.8.3             |
| 2026-12-10 |                                                                                                | [Moments in the tale](specs/2026-12-10-moments-in-the-tale-idea.md)                                        | 0.8.4             |

The older plans and specs of the abandoned design are in [docs/archive/superpowers/](../archive/superpowers/).

## Keeping it current

- When the work for a release closes, move its detail here and leave **one row** in the roadmap's summary table.
- When a plan or spec ships, move it to `plans/` or `specs/` here and add a row above.
- Do not edit the release files to look current. Add a dated note in place, and update the architecture doc that describes how it works now.
