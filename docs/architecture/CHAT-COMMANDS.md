# Chat commands: in character, out of character, whispers and quick messages

Decided with Andy 2026-11-11. **Status: built 2026-11-11** (shared parser, server, web app and desktop app; unit-tested, **not yet seen in a browser or a running window**). Items marked _(my call)_ are my choices, made where
Andy's decisions left a gap; they are the first things to correct. This is the "power of the chat system": one
composer, in the desktop app and in the web app (`/app`), where a leading `/` opens an autocompleting list of commands.

## Why

Table chat has two jobs that fight each other. It is where the table _plays_ (what a character says and does) and
where people _coordinate_ ("running late", "my mic is dead"). Mixing them pollutes the record: the session summary
should not mention that someone was ten minutes late. So every line carries a **kind**, the kind decides how it
looks and whether it reaches the recording, and slash commands are the fast way to choose one.

**An ordinary line, typed with no command, is in character (IC).** Most table chat is the character talking; only
the exceptions need a command.

## The kinds

| Kind    | Typed as                                 | Means                                          | In the recording transcript and summaries? |
| ------- | ---------------------------------------- | ---------------------------------------------- | ------------------------------------------ |
| `chat`  | a plain line                             | in character, ordinary                         | yes                                        |
| `say`   | `/say …` or `/say-<language> …`          | what the character actually says, aloud        | yes                                        |
| `do`    | `/do …` (alias `/me`)                    | what the character does                        | yes                                        |
| `ooc`   | `/ooc …` and the quick commands          | out of character: the people, not the roles    | **no, never**                              |
| whisper | `/tell <name> …`, `/w <name> …`, `/dm …` | private line to one person (existing whispers) | **no, never** (as today)                   |

OOC lines stay visible in the live chat and its scrollback for the table, but are excluded from the transcript, the
summaries and search. _(my call: "stay out" read as out of the **record**, not hidden from the table.)_

## Commands

| Command                         | Does                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/say [language] <text>`        | The character speaks, in Common unless a language is **picked**: right after `/say` a list of languages opens and Tab or Enter confirms one (it becomes `/say-<language>`); a language word typed by hand is never guessed (2026-11-25).                                                                                                                                                       |
| `/take [item]`, `/stash [item]` | Take an available item for yourself or the party stash; the list of available items autocompletes; with no item, open the inventory on Available (2026-11-25).                                                                                                                                                                                                                                 |
| `/say-<language> <text>`        | Speaks in a language, for example `/say-elvish Hi`, `/say-dwarvish Drinks on me!`.                                                                                                                                                                                                                                                                                                             |
| `/do <text>`, `/me <text>`      | A small action, often one a skill check might follow, mostly outside combat (in a fight players say what they do aloud): _Thorin nods to the trader._ Shown with an icon, not a `*`: the skill icon (a d20), or a best guess from the first word (`actionIconName` in `ui-kit`: jump, dance, shout, cast, hide, and so on; singular, plural, -ing and -ed alike; only the first word is read). |
| `/ooc <text>`                   | Out of character.                                                                                                                                                                                                                                                                                                                                                                              |
| `/tell <name> <text>`, `/w …`   | Whisper to one person at the table. **The name autocompletes** (members only).                                                                                                                                                                                                                                                                                                                 |
| `/dm <text>`                    | Whisper to the DM, no name needed. If you are the DM, it says so instead.                                                                                                                                                                                                                                                                                                                      |
| `/late [note]`                  | OOC "running late" (with the note, e.g. `/late 20 min`) **and** RSVP "late" for the next session.                                                                                                                                                                                                                                                                                              |
| `/cant [note]`                  | OOC "can't make it" **and** RSVP "no" for the next session.                                                                                                                                                                                                                                                                                                                                    |
| `/work`                         | OOC "still at work" and RSVP "late".                                                                                                                                                                                                                                                                                                                                                           |
| `/brb`, `/afk`, `/back`         | OOC presence notes. No RSVP change.                                                                                                                                                                                                                                                                                                                                                            |

The quick commands post a ready-made line ("Sam is running late: 20 min") so nobody has to type it. With no upcoming
scheduled session they post the chat line only. RSVP values are the existing `yes | late | no`.

`/say-dwarven` is accepted as well as `/say-dwarvish` (a short alias table), because people type what they say.

## Autocomplete

- The `/say-<language>` shorthand is never listed with the commands: it appears only once the dash is typed (`/say-`), and the same will hold for `/npc-<language>` (Andy, 2026-11-25). The everyday route is `/say` and the language list.

- Typing `/` at the start of the composer opens a list, filtered as you type: the command, a one-line description
  and its usage. **Up/Down** move, **Tab or Enter** complete, **Escape** closes. Typing `/say-` lists the languages.
- After `/tell ` or `/w `, the list becomes the table's members (display or character name), without yourself.
  The inserted name is matched longest-first against the real member list on send, so names with spaces work
  _(my call: no quoting syntax to learn)_.
- A line that merely starts with `/` but names no known command is **sent as plain text**, not rejected, so a
  stray slash never loses a message; the composer warns "no such command" before sending when it is clearly a typo
  of one _(my call)_.
- One shared command table and parser, in `shared/` (TypeScript), used by both composers, so the two never
  disagree. The desktop app's Rust sync client only carries the result; it does not parse.

## Style

Kinds must be told apart without relying on colour alone (accessibility), and must follow the theme and light/dark.

- **`chat`** (IC): the normal bubble, with the character's name. Some theme colour on the name, no decoration.
- **`say`**: set in quotation marks with a serif, slightly larger face, so speech reads as speech.
  _(my call: Andy asked for "a different text decoration or similar".)_
- **`do`**: italic, prefixed with the name, no bubble background, like a stage direction.
- **`ooc`**: smaller, muted, a dashed edge and a small "OOC" tag. A screen reader hears "out of character".
- **Whispers**: as today.

### Languages

`/say-<language>` **does not change the text**. It changes how it is _set_ and adds a small inscription so
everyone knows what was spoken: a per-language style preset (a font stack and letter-spacing, chosen to suggest the
tongue: flowing for Elvish, blocky for Dwarvish, angular for Infernal) and a caption such as _"in Elvish"_ under the
line. The caption is real text, so it is read by assistive technology and copied with the message. _(my call:
bundled web fonts, fetched only when used (see below); a language falls back to a system stack if a font cannot load.)_

Built-in languages (the D&D 5e set, one table in `shared/`): Common, Dwarvish, Elvish, Giant, Gnomish, Goblin,
Halfling, Orc, Abyssal, Celestial, Draconic, Deep Speech, Infernal, Primordial, Sylvan, Undercommon, Thieves' cant,
Druidic. The `lang` sent over the wire is a key from this table; the server rejects anything else.

### Fonts

Every language has **its own typeface**, chosen by the client from the language's `key` (Dwarvish in Alegreya SC, Elvish in
Cormorant Garamond italic, Giant in Uncial Antiqua, Celestial in Cinzel Decorative, Abyssal in Black Ops One, and so on; the
full table, with the reasoning, is in [ICONOLOGY.md](ICONOLOGY.md#language-fonts)). The table lives once in `ui-kit/`
(`LANGUAGE_FONTS`) and both clients use it, so a line looks the same on the desktop and the phone. The server never sees any of
it: the wire carries only `key` and the coarse `style`, and the client falls back to that `style`'s system stack for a key it has
no font for (a language a newer server adds).

The fonts are **bundled with each client, never loaded from the internet**, and an `@font-face` file is downloaded by the
browser only the first time a line in that language is shown, so a table that never speaks Goblin never fetches the Goblin
font. Nothing loads at startup. They are SIL Open Font Licence 1.1 and come from the Fontsource npm packages, which carry their
licence files into the build. A font that cannot load falls back to a system stack, and the "in {language}" caption keeps the
meaning either way. The first use of a language can flash the fallback face for an instant (`font-display: swap`).

### Future: polyglots (not designed in detail, not built)

Masking a language for people who do not speak it needs the server to know each character's languages and to send
each recipient either the text or a masked version, so the original never reaches someone who cannot read it
(masking in the client would leak it). The wire model keeps that open: the language travels as its own `lang` field
and the **text is never altered by the speaker's client**. Open questions for then: what the recording keeps (the
original, or only what an average listener would understand) and how a DM sees everything.

### `/npc-say` and `/npc-do`: the DM speaks as a character (0.7.2; renamed 0.8.2)

`/npc-say [language] <name> "words"` is the DM's version of `/say`, and `/npc-do <name> "action"` of `/do`. Until 0.8.2 these were `/npc` and `/npc do`; both older spellings still work (`/npc` is an alias of `/npc-say`) and are never listed. Two commands instead of one with a hidden mode word means the name list opens straight after the one chosen, with no guessing whether the next word is a language, `do` or a name (Andy, 2026-12-09). **Only the DM has it.** The line
shows the character's name where a player's character name would be, in the same quoted serif style (or the action style), with the
language caption when there is one: `/npc Elvish Mother Tidewarden "Welcome."`.

- **Syntax:** the name is everything before the first double quote; the words are inside the quotes (a closing quote may be left
  off). A language comes first, but only if the first one to three words name one **and** a name is left: `Elvish Mother Tidewarden`
  is Elvish, `Old Pete` is a name, and a name that starts with a language (`Orcish Pete`) is read as that language, so it needs
  `Common` written first. With `/npc-do` or `/npc-say` a first word `do` is just part of a name; only the older `/npc do <name>` takes it as the action marker. No quotes, no name or no words: the composer says what
  is missing and sends nothing. The name is at most 64 characters.
- **Autocomplete:** the command list shows `/npc-say …` and `/npc-do …` as two lines; after `/npc-say ` the language list opens as for `/say`. They are in the DM's list only. For the DM, `/say` and `/do` stay the default and come first, as for a player; their character forms are listed right after them, and at the end of the language list under `/say `. Nothing is chosen for the DM.
- **How it looks:** the character has its own avatar (a coloured disc with its initials, dashed) and the line sits on the left as another speaker's does, for the DM too, who gets only a quiet "you" beside the name.
- **Only the DM.** A player who types it is told it is the DM's command; the **server rejects** it from anyone else.
- **Who sees the sender.** The line is sent by the DM's account but **players never receive it**: the server swaps it for
  `{ userId: "", name: <character> }` for everyone who is not a DM, in the live frame, in a reconnect's replay, in the snapshot a window
  opens with, and in History (`backend/src/lib/chat/npcView.ts`). The DM gets the whole line and sees a quiet "you" beside the name.
- **In the record.** It is in-character speech, transcribed with the rest; the recording's chat events and so the summaries name the
  character, not the DM. It is never `ooc` and never a whisper.
- **Wire:** the optional `speaker` on `send` and on `ChatMessage` (protocol 5, 0.7.0). No new field.
- **Remembered names (desktop only):** the DM's app keeps the characters spoken as at each table, in this computer's storage (`vtt.npcNames.<table>`, up to 100, most recent first, one entry per name whatever its case, with the language last used; an action line leaves the language alone). After `/npc-say `, `/npc-do ` (or the older `/npc ` and `/npc do `, or after a typed language) the matching names come first in the list, narrowed by what is typed; picking one writes `/npc-say [language] <name> "` or `/npc-do <name> "`. From 0.8.2 the people the campaign's memory has met follow the names spoken as, marked "Met in a session". An X beside each forgets it (Shift+Delete too). Nothing is sent to the server, and the phone does not remember names.
- **Not included:** the campaign's own list of NPCs (0.8.0, with campaign memory), portraits.

## Wire and storage

- `ChatMessage` (backend/src/types) gains `kind: 'chat' | 'say' | 'do' | 'ooc'` (default `chat`) and an optional
  `lang` (only valid on `say`). Whispers keep `recipientId` and are always `chat`-styled.
- Client to server: the existing chat-send message carries `kind` and `lang`. Server to clients: the existing
  chat-line event carries them back. The server validates `kind` and `lang` against fixed lists and applies the
  existing length limits to `text`.
- OOC is the rare case, so the model is "everything is IC unless marked": the new `kind` column defaults to `chat`
  (existing rows and old clients need no migration), and keeping OOC out of the record is one filter on
  `kind !== 'ooc'` where chat reaches the recording and search, not a rule spread across the system.
- The recording timeline's `onChat` hook (`backend/src/lib/recording/capture.ts`) skips `ooc`, so OOC never
  reaches the transcript, summaries or search. A test pins this.
- Old clients that ignore the new fields show every line as plain `chat`, which fails safe (OOC just looks like
  normal text on screen) but **would not** be kept out of the record by them: that exclusion is on the server, so it
  holds for every client.
- **Version:** these are additive fields on the `chat` messages. The 0.4 line is unreleased, so no extra bump is
  needed _(my call)_; once 0.4 ships, a change like this bumps MINOR and `PROTOCOL_VERSION` as usual
  ([VERSIONING-AND-DEPLOYMENT.md](VERSIONING-AND-DEPLOYMENT.md)).
- **Recording notice:** the wording promises less than before for OOC (typed OOC is no longer recorded), so the notice
  needs no change.

```mermaid
flowchart LR
  C[Composer] -->|parse /cmd with shared table| P{kind?}
  P -->|chat, say, do| S[Server: validate, store, broadcast]
  P -->|ooc, quick cmds| S
  P -->|tell, w, dm| W[Whisper: private to sender and recipient]
  S -->|chat, say, do| T[Recording timeline and search]
  S -.->|ooc| X[Live chat only]
  P -->|late, cant, work| R[RSVP for the next session]
```

## Build order (when approved)

1. `shared/`: the command table, the language table and aliases, the parser, with tests.
2. Backend: `kind` and `lang` on chat messages (both stores), validation, the `onChat` OOC skip, RSVP side effect
   for `/late` `/cant` `/work`, tests.
3. Web app (`/app`): composer with autocomplete, the kind styles and language captions.
4. Desktop app: the same composer behaviour and styles in the panels (Rust only carries the fields).
5. Docs: RECORDING-AND-SUMMARIES.md (OOC is not recorded), SYNC-PROTOCOL.md (the fields), PLAYER-GUIDE.md (the commands).
