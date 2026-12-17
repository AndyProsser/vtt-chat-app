# Lore Import: archive, Move to Notes, and the "build finished" email (0.9.1)

Short design, agreed with Andy in conversation on 2026-12-17 (his corrections to the first proposal are marked).

## Why

A DM adds a batch of sources, presses Build and walks away. Afterwards the sources are clutter on the Build screen, but
the DM may want them again: to check what a suggestion came from, to put a map in Notes, or to build again. And nothing
tells the DM the build is done.

## What

- **Archive hides, it does not remove.** A source is archived automatically once a build has read it as it is now **and
  every suggestion that came from it has been accepted or skipped** (a picture can back a handout suggestion). The
  archived source drops off the Build screen and into an **Archived** section, still in Recall, still the DM's alone.
  _Andy: archiving just hides it from Build; the content is still there._
- **Deleted 30 days after the review is done**, which is when it was archived. _Andy: hold until the review is done
  plus 30 days; 30 is a default, not a rule._ The operator sets the number of days (`LORE_ARCHIVE_DAYS`, default 30;
  0 keeps archived sources until the DM deletes them). The DM can delete early, or **restore** a source to the Build
  screen. Editing an archived source restores it (its words changed, so it is not "built" any more). Accepted
  suggestions never depend on the source: they were copied when accepted.
- **Move to Notes** for an archived picture or PDF: the file becomes a Notes attachment and leaves Lore Import
  (moved, not copied, so it is not stored twice). Notes takes pictures and PDFs only.
- **Email at the end of every build run**, if the server has SMTP: one message to the campaign's DM, "N suggestions are
  ready to review" (or "finished, nothing new", or "could not finish") with a link. _Andy: always, not only when the DM
  is away; people press Build and come back later._ Without SMTP nothing is sent and nothing queues up. Counts and the
  campaign name only; never a line of the DM's material.

## Approaches considered

1. **Lazy, in the service** (chosen): archive when the DM looks and in the daily sweep; the email from a one-minute
   backend task that picks up finished builds. No new wire types, only new REST routes, so it fits a patch.
2. Worker does both. Rejected: the worker has no mail transport, and its media view is read-only.
3. A `built`/`archived` field on `LoreSource`. Rejected: a `shared/` wire change means a MINOR and protocol bump.

## Wire (routes only)

`GET /lore/archive`, `POST /lore/sources/:id/restore`, `POST /lore/sources/:id/to-notes`. The overview's `sources`
no longer lists archived ones. Old clients simply see a shorter list.

## Data

`lore_sources.archived_at`; `lore_builds.notified` (existing rows are marked notified, so the first start after this
update sends nothing about old builds).
