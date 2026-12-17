# Lore Import in the web app

**Status:** approved by Andy, 2026-12-17 (designed in conversation, with mock screens). **Target:** 0.9.1 (`0.9.1-dev.2`).
Extends the [Lore Import design](2026-12-15-0.9.0-lore-import-design.md), which was desktop only.

## Why

The phone is where a DM has an idea: walking, on the couch, talking it through. The desktop is a poor place to speak
into and a good place to tidy up. And going through suggestions five at a time is a better use of a phone than
scrolling.

## What the DM gets

A **Lore import** page in the web app (DM only, only on a server with AI), opened from the menu and from a button in
Notes. Phone and desktop browser get the same page; a wide window shows it in two columns.

- **Record.** A large round button with rings, still when idle and pulsing red while recording. Tap to start, tap to
  stop. Pause and Discard while recording. Stopping uploads at once, named by date and time, with **Undo**. The screen
  is kept awake; if the page is hidden (a call, the lock button) recording stops and what was said is uploaded.
- **Add** files, a photo, or pasted text.
- **Sources**, with their state. A transcript can be read and corrected; a failed one retried; any can be deleted.
- **Build** takes everything that is ready. Sources still transcribing wait for the next Build, as on desktop.
- **Review**, one suggestion at a time: Accept or Skip, or pick one of two when sources disagree. Every answer is saved
  as it is tapped, so leaving after five and finishing on another device needs nothing special. On a keyboard, Enter
  accepts and S skips.

## Approaches

| Approach                                     | For                                                | Against                                                          |
| -------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| Convert to WAV in the browser                | No server change                                   | 1.9 MB a minute over mobile data; our own audio code in the page |
| **Upload what the browser records** (picked) | 0.25 to 0.5 MB a minute; no audio code in the page | Server must recognise WebM and more MP4 brands                   |
| A native phone app                           | Background recording                               | A whole new client for one feature                               |

## Server changes

No wire change: one REST route is added and uploads accept more formats.

1. Lore Import accepts **WebM** and the common **MP4 brands** as narrations, by first bytes. Only Lore Import: handouts
   and the soundboard keep their narrower list. ffmpeg is still told the demuxer and never probes.
2. The cap on narrations waiting for transcription goes from 2 to 10. Two was right for a desktop button; on a phone
   three thoughts in a row is normal. The campaign's storage cap still bounds it.
3. **Notes saves check what they are replacing.** New route `POST /gm/notes/save` with the `updatedAt` the editor
   started from; 409 if the page has changed since. Both editors (web and desktop) use it. Reviewing on a phone while
   the desktop editor is open would otherwise make a silent overwrite of accepted suggestions likely.

## Not in scope

Editing a suggestion before accepting it, recording in the background, players, offline capture.

## Done when

On an iPhone and an Android phone: record a minute, see it transcribe, Build, accept five suggestions, and finish the
rest on a desktop.
