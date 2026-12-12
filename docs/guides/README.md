# Guides

Plain-language guides for the people who run and use VTT Chat App. The architecture documents in
[`../architecture/`](../architecture/OVERVIEW.md) explain **why** things are built the way they are; these
explain **what to do**.

| Guide                                       | For                      | Covers                                                          |
| ------------------------------------------- | ------------------------ | --------------------------------------------------------------- |
| [Operator guide](OPERATOR-GUIDE.md)         | whoever hosts the server | Install, first run, configure, operate, back up, update, fix    |
| [Hardware guide](HARDWARE.md)               | whoever hosts the server | What to buy or reuse on a budget, and how long the AI takes     |
| [AI tuning guide](AI-TUNING.md)             | whoever hosts the server | Making the summaries faster or better: GPU fit, models, context |
| [Player guide](PLAYER-GUIDE.md)             | players                  | Join a table, voice, chat, handouts, loot, recording, settings  |
| [DM guide](DM-GUIDE.md)                     | Dungeon Masters          | Sessions, voices and groups, the soundboard, notes, invites     |
| [Installing the app](INSTALLING-THE-APP.md) | players                  | The desktop app on Windows, macOS and Linux; first-run warnings |
| [Releasing](RELEASING.md)                   | whoever cuts a release   | Tag, build signed installers in CI, publish to each server      |

**Status: drafts** (started 2026-11-10). They describe what is built and tested; each guide marks the
steps that have not yet been tried on a real machine by someone other than the author, and those are the
first things to correct. If you follow a guide and it is wrong or unclear, that is a bug in the guide:
tell the author, or fix it and send the change.

The Install, Player, DM and Operator guides also ship with each server and are shown at `/help` and in the
app's help window (`/help` in chat); the help viewer builds a Contents list from the headings, so the guides
carry none of their own and their headings are not numbered.

Keeping them true: when a feature changes, the guide for it changes in the same commit (see
[CLAUDE.md §17](../../.claude/CLAUDE.md)).
