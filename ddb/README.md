# ddb

**Optional** D&D Beyond character import. Not part of the default install and not on any critical path — see [CLAUDE.md §8.7](../.claude/CLAUDE.md).

**Status:** built (see [DDB-SYNC.md](../docs/architecture/DDB-SYNC.md)); off unless the operator sets `DDB_SYNC=1`. Not yet run against the live service.

## What it is

A small, pure module: read the id from a public sheet address, fetch the character from the sheet's own public service, and parse name / race / class / level / portrait address. The backend does the syncing (link, sync now, hourly timer). Public sheets only; no login, no cookie.

## What was removed, and why

D&D Beyond is not used for sign-in: identity is this app's own ([CLAUDE.md §11](../.claude/CLAUDE.md)). This module only reads public character sheets.

## Non-Goals

No bulk scraping, no caching of DDB content beyond what an import needs, no modification of DDB data, no embedding of DDB pages. See the third-party notice in [README.md](../README.md).
