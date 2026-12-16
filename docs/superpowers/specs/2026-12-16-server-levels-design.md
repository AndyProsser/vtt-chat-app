# Server levels: Table, Assistant, Chronicle

**Status:** design for review, not started. **Target:** a patch after 0.9.1 (no wire change).
**Asked for by:** Andy, 2026-12-16: "these feature settings seem a little confusing. I'd like to simplify that and
perhaps have a stepped configuration from basic through to full-featured."

## Why

What a server does is currently decided in four places that must agree:

1. an installer flag (`--with-records`, `--records-remote`, `--records-compat`, `--ai`, `--ai-remote`, `--no-records`);
2. `COMPOSE_PROFILES` in `.env`, which decides which containers run;
3. `FEATURE_AI` and `FEATURE_RECORDING`, which decide what the apps show, and are **guessed from `RECORDINGS_DIR`**
   when unset;
4. the `ai.*` settings in the database, which decide where the models are.

An operator has to know all four. They can also disagree, and today they do: `compose.yml` always sets
`RECORDINGS_DIR` for the backend, so **a plain Compose install tells the apps it has AI and recording** and shows
features with no worker behind them.

## Goals, non-goals, anti-goals

**Goals**

- An operator answers at most two questions: how much should this server do, and where do the models run.
- One command shows the answer and one command changes it.
- What the apps show and what the containers run come from the same value.
- Every existing install keeps doing what it does today, with no action from its operator.

**Not in scope**

- Email, single sign-on, D&D Beyond sync, the Cloudflare tunnel, TURN. They depend on none of this and stay as
  independent add-ons.
- Per-campaign levels. This is a property of the server.
- A web UI for it (CLI only, per CLAUDE.md §7).
- New container images, or renaming the existing Compose profiles.

**This has failed if** an update switches off recording for a group that records, or if the operator still has to edit
`COMPOSE_PROFILES` by hand for anything ordinary.

## The model

### Question 1: the level

Each level includes the one before it.

| Level       | Players and DMs get                                                                          | Adds these containers   | Comfortable on |
| ----------- | -------------------------------------------------------------------------------------------- | ----------------------- | -------------- |
| `table`     | Voice, chat, whispers, handouts, loot, soundboard, scheduling, search by words               | none                    | 2 to 4 GB RAM  |
| `assistant` | + Lore Import (including voice memos and **Record** in Notes), search by meaning             | worker, Whisper, Ollama | 8 GB RAM       |
| `chronicle` | + session recording with the consent cue, transcripts, tales, DM brief, memory from sessions | Egress                  | 8 GB + disk    |

The RAM figures are for models on this server, and are to be re-measured while building.

### Question 2: where the models run

Only asked at `assistant` and `chronicle`.

| Models   | Speech to text (Whisper) | Writing (LLM)            | Search by meaning | What leaves the server      |
| -------- | ------------------------ | ------------------------ | ----------------- | --------------------------- |
| `here`   | this server              | this server              | this server       | nothing                     |
| `remote` | your other machine       | your other machine       | this server       | text and audio, to your box |
| `cloud`  | this server              | Claude or OpenAI, by key | this server       | text, to the provider       |

Search by meaning is always on this server, in every row. A DM's search embeds locally by design, so that it works
while the gaming PC is asleep, and the model is 45 MB. **Today's `*-remote` profiles start no Ollama at all, so those
servers silently fall back to search by words.** Under this design they run Ollama with the embedding model only.

`cloud` moves only the LLM: audio is the most private thing we hold and Whisper is affordable locally. An operator who
wants remote or cloud transcription as well can still set `ai.transcription.*` directly; the presets do not take those
settings away.

### How it maps onto what exists

```mermaid
flowchart LR
  L["VTT_LEVEL<br/>table / assistant / chronicle"] --> D["vtt-admin derives"]
  M["VTT_MODELS<br/>here / remote / cloud"] --> D
  D --> P["COMPOSE_PROFILES<br/>which containers run"]
  D --> S["ai.* settings<br/>where the models are"]
  L --> F["backend<br/>what the apps show<br/>and what the API allows"]
```

| `VTT_LEVEL` | `VTT_MODELS`     | Profile written  |
| ----------- | ---------------- | ---------------- |
| `table`     | (ignored)        | none of the four |
| `assistant` | `here` / `cloud` | `ai`             |
| `assistant` | `remote`         | `ai-remote`      |
| `chronicle` | `here` / `cloud` | `records`        |
| `chronicle` | `remote`         | `records-remote` |

The four profile names stay as they are and become an implementation detail. Anything else in `COMPOSE_PROFILES`
(for example `tunnel`) is preserved, as is `COMPOSE_FILE` (the GPU and no-AVX overlays). GPU and no-AVX are not levels
or model choices: they are how `here` runs on particular hardware, and stay detected or flagged as now.

## What the operator sees

```text
$ vtt-admin level
  This server:  Assistant
  Models:       here (qwen3.5:4b, Whisper small)

    Table       voice, chat and the table tools
  ● Assistant   + Lore Import, search by meaning
    Chronicle   + recorded sessions, transcripts and tales

  Change it:  vtt-admin level chronicle
              vtt-admin models remote http://192.168.1.50:11434
```

`vtt-admin level <name>` says what it is about to do before doing it, and asks once (`--yes` to skip):

```text
$ vtt-admin level chronicle
  Assistant -> Chronicle
    starts     egress (downloads about 4 GB)
    players    will see Record and session history
    keeps      everything already here
  Continue? [y/N]
```

The installer asks the same two questions on a fresh install, and takes `--level` and `--models` for scripts. The old
flags keep working as aliases.

| Old flag           | Means                               |
| ------------------ | ----------------------------------- |
| `--no-records`     | `--level table`                     |
| `--ai`             | `--level assistant`                 |
| `--ai-remote`      | `--level assistant --models remote` |
| `--with-records`   | `--level chronicle`                 |
| `--records-remote` | `--level chronicle --models remote` |
| `--records-compat` | `--level chronicle`, no-AVX overlay |

## Rules

1. **`VTT_LEVEL` is the one source of truth** for what the apps show. When it is set, the backend ignores
   `RECORDINGS_DIR`, `FEATURE_AI` and `FEATURE_RECORDING` for this purpose. When it is unset, behaviour is exactly as
   today, so pulling new images without running the updater changes nothing.
2. **The API enforces the level.** Hiding a button is not enough: below `chronicle`, starting a recording is refused;
   at `table`, the AI routes are not mounted. An older app gets a clean refusal.
3. **Going down never deletes anything.** Recordings, tales, memory and Lore Import sources stay in the database and on
   disk, and come back if the level goes back up. Freeing the space stays a separate, explicit command.
4. **Tales that already exist stay readable** at any level. Losing the ability to make new ones is not a reason to hide
   a group's history.
5. **Going down is refused while a session is being recorded.** Queued AI jobs are named in the confirmation and wait
   until the worker is back.
6. **Choosing `remote` or `cloud` says what will leave the server** in the confirmation (CLAUDE.md §2.2), and `remote`
   is tested for reachability before anything is changed.
7. **API keys are never arguments.** `vtt-admin models cloud` reads the key from a hidden prompt or a file.

## Existing installs

The updater (`get.sh` on an existing install) writes `VTT_LEVEL` and `VTT_MODELS` once, from what is there, and prints
what it decided. It looks at both `COMPOSE_PROFILES` and the containers that are actually running, because some
operators start a profile by hand.

| Found                                                                  | Becomes                                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------------- |
| `records` or Egress running                                            | `chronicle`, `here`                                           |
| `records-remote`                                                       | `chronicle`, `remote`                                         |
| `ai`                                                                   | `assistant`, `here`                                           |
| `ai-remote`                                                            | `assistant`, `remote`                                         |
| no profile, no worker, no Egress, **no recordings**                    | `table`                                                       |
| no profile, but recordings or tales exist, or anything else unexpected | left unset, and the operator is told to run `vtt-admin level` |

The last row is deliberate: when in doubt, change nothing and say so. A wrong guess downward is the one outcome this
must not have.

## Native install

`install.sh` takes the same `--level` and `--models` and writes the same two values to `/etc/vtt/vtt.env`; systemd units
stand in for profiles. `chronicle` natively still needs the Egress container alongside, as today, and the command says
so instead of reporting success.

## Approaches considered

| Approach                                                         | For                                                      | Against                                                                                                    |
| ---------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Document the current flags better                                | No code                                                  | Leaves four places to keep in step, and leaves the plain-install bug                                       |
| **Levels as a thin layer over the existing profiles** (proposed) | Small; reversible; same containers and images as today   | Two layers exist underneath for anyone debugging                                                           |
| One stack always running, features toggled at runtime in the DB  | No restart to change level; could be a button in the app | Idle Whisper, Ollama and Egress (4 GB image) on every small server, or the backend needs the Docker socket |

## How it is verified

- Unit tests for the backend's level handling, including unset (today's behaviour) and each refused route.
- Shell tests for the derivation table, the migration table row by row, and that `tunnel` and `COMPOSE_FILE` survive.
- On the dev VM, before release: update a copy of a recording install and confirm it still records; fresh install at
  each level; `table` -> `chronicle` -> `table` -> `chronicle` with a tale still readable at the end.

## Left to the build

- Exact wording of command output and installer questions.
- Whether `vtt-admin level` lives in the host wrapper alone or shares code with the backend CLI.
- How the embedding-only Ollama is expressed in Compose (a profile on the existing service is the expected answer).

## For Andy to check

These are my calls, made so the design is concrete. Say if any is wrong.

1. **The names** Table, Assistant, Chronicle.
2. **`remote` installs gain a local Ollama** (embedding model only) so search by meaning works. It is one more
   container on those servers.
3. **`cloud` means cloud LLM only**, with Whisper staying on the server so audio never leaves by default.
4. **Old tales stay readable after stepping down** to Table or Assistant (rule 4).
