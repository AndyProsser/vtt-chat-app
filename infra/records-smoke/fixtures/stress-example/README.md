# Stress campaign example

A two-line campaign in the shape of the real one, used by `stress/fixture.test.ts`. The real content (bible, eight session scripts,
answer key `plants.json`, `expect.json`, DM notes) lives in `fixtures/stress/`, which is **gitignored on purpose**: Andy keeps it local
so the answer key does not leak into anything that reads the repo (2026-12-10). Everything that reads it takes a directory, so a run
against the example needs no private files.

Files: `campaign.json` (cast, sessions, canaries, DM canaries), `session-N.txt` (the Lanterns line format), `gm-notes.md`,
`plants.json` (every planted error and its check), `expect.json` (what memory must and must not hold after each stage).
