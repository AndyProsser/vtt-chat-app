# Lore Import test material

A made-up campaign, written the way a DM's notes really look: a journal, notes typed on a train, a pasted Discord chat,
some half-tidy prep, two handouts and a loot list. Give the six files in `sources/` to Lore Import and score what comes
back against `answer-key.json`. Used by Task 14 of
[Plan 2](../../../../../docs/superpowers/plans/2026-12-16-0.9.0-plan-2-lore-import.md), and handy to paste in by hand
when trying a dev build.

| What is planted                       | How many | A good build                                                                      |
| ------------------------------------- | -------- | --------------------------------------------------------------------------------- |
| Facts, spread over the five sections  | 24       | finds most of them, in the right section                                          |
| Lines already in the template's shape | 5        | become memory entries with no model call                                          |
| Contradictions between files          | 3        | asks the DM which is true, and picks neither itself                               |
| Handouts written out in full          | 2        | offers both, word for word                                                        |
| Loot                                  | 4 lines  | offers them as prepared loot                                                      |
| Traps                                 | 5        | does not name the monster, turn a "maybe" into a fact, or file "buy milk" as lore |

It is a fixture: if a file changes, change the key with it. Real notes make a better test of whether it is any good;
these are for noticing when it gets worse.
