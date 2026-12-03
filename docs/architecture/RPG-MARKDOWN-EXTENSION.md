# Language Spans in Markdown

**Status:** Designed and accepted (Andy, 2026-11-24; cut down from the first "RPG Markdown" draft). **Built 2026-11-25** (the 0.6.3 to 0.6.7 polish, 0.6.4): both apps render it, the storyteller may write it; **not yet seen in a real window**. It draws on the font work that shipped in 0.6.3 ([ICONOLOGY.md](ICONOLOGY.md)).
**Wire change:** none. The span is ordinary Markdown text stored as today.
**Plan:** Task 11 of [2026-11-24-typography-and-icons.md](../tracker/plans/2026-11-24-typography-and-icons.md).

## What this is for

The DM, and the AI storyteller when it writes a tale, can put a snippet **in a language** inside handouts, notes and
tales: an inscription in Dwarvish, a line of Elvish in the middle of a paragraph. It is drawn in that language's font,
exactly as a `/say-elvish` line is in chat, and it follows the same reading switches (force readable turns it to Inter).

That is the whole feature. The story stays the centre: tales and handouts stay plain Markdown that reads fine
anywhere, with this as one small garnish.

## Syntax

It should feel like Markdown, so it **is** Markdown: a link whose target is the language.

```markdown
The door bears a warning: [Khazad ul barak](lang:dwarvish), "the mountain forbids".
```

- **Inline:** `[text](lang:<language>)`, where `<language>` is a language key (`elvish`, `deep-speech`, `thieves-cant`,
  and so on; the same keys chat uses, with the same aliases such as `dwarven`).
- **Block** (a whole inscription or verse): a fenced block whose info string is the language.

````markdown
```dwarvish
Khazad ul durin.
Barak thorin ang.
```
````

**Why this and not custom directives:** it needs no new parser, only a hook the renderers already have; and it
**degrades to plain readable text** everywhere else. In any other Markdown viewer, an export, or a search index, the
inline form is just a link with the words as its text, and the block form is a code block with the words inside. The
text is never altered, so search, summaries, memory and the AI that reads a tale back all see ordinary words. A model
writing a tale only has to remember one familiar shape, and a typo costs a missing font, not a broken page.

An unknown language key is left as plain text. `lang:common` is plain text.

## How it renders

Both clients' `MarkdownView` already turn links into inert text (a handout must never reach out). They gain two
small changes, shared from `ui-kit/`:

1. Let `lang:` links through react-markdown's URL filter (it drops unknown schemes by default).
2. Render a `lang:` link as `<span style={languageTextStyle(key, prefs)}>`, with the language's name as a tooltip, and
   a fenced block with a language info string as a block of the same, in place of a code block. Every other link stays
   inert text, as today, and ordinary code fences are unaffected.

It is the same `languageTextStyle` chat uses, so a language looks the same in a tale, a handout and a chat line.

## Tables, checklists and numbered lists (0.6.7)

Handouts and the Game Master's notes (desktop and phone) also draw **GitHub-flavoured Markdown**: tables,
`- [ ]` / `- [x]` checklists (the boxes are display only; tick them by editing the text), and ~~strikethrough~~.
Numbered lists (`1.`) are plain Markdown and work everywhere. **Why only there:** those two are long, structured
documents; a schedule's note, a campaign description, session notes and the bard's tales are short prose, and
keeping them simple means a stray `|` or `[ ]` never turns into a table. It is one switch (`rich`) on the
renderer (`MarkdownView` on both the desktop and the phone, and `NotesMarkdown` for the GM's notes), so adding it
to another surface later is one word. Links stay inert text even when rich: a bare web address is not made
clickable (the GM's notes keep their own link handling).

A table needs each row on its own line, with a divider row under the header:

```markdown
| Name | Role        |
| ---- | ----------- |
| Bunt | Quest giver |
```

Pasting from somewhere that drops the line breaks leaves the rows on one line, which is just text.

## For the AI storyteller

One rule is added to the bard's prompt (`buildStoryPrompt`, every storyteller): _the foreign speech of a language may be written as
`[text](lang:<language>)`; use it sparingly, only when the notes or chat name the language_. The tale keeps its
creative licence ([bard creative licence](RECORDING-AND-SUMMARIES.md)); the span adds no facts. Spoken audio does not
carry a language tag, so the storyteller only knows a language where a chat line (`/say-elvish`) or the DM's notes say so.

## What was in the first draft and is not here

Cut on purpose, because each is either already handled elsewhere or not needed to put the story first:

| Dropped from the draft                                          | Why                                                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Directives for speech, action, whisper, OOC, thought, narration | Chat carries these as data (`kind`, `lang`); in prose, narration is just paragraphs              |
| Letter, journal, book, scroll, quest directives                 | Presentation templates. Add one when a real handout needs it                                     |
| Dice `[[1d20]]`                                                 | Dice are a project non-goal ([CLAUDE.md §13](../../.claude/CLAUDE.md)); the game log is separate |
| Inline references (`@`, `$item:`, `$spell:`)                    | Need a data source that does not exist yet                                                       |
| Reserved directives (`map`, `combat`, `cinematic` …)            | VTT features, out of scope                                                                       |
| YAML frontmatter, "MUST" renderer compliance                    | Ceremony nothing needs                                                                           |
| Typography and polyglot tables                                  | Already in [ICONOLOGY.md](ICONOLOGY.md); two copies is how drift starts                          |

**Polyglot** is unchanged and still future: it would be a server-side mask over the text a reader may not understand
(masking in the client would leak it), and the span format leaves room for it because the language is kept as data
next to the unaltered text.

## Known limits

- **Search snippets show the markup.** The records search matches the stored text, so a tale's search snippet can show `[Khazad ul barak](lang:dwarvish)` as written, and a search for the language's name (`dwarvish`) finds tales with a span in it. Both are harmless; stripping the link in snippets is a later polish.
- **Only handouts, notes and tales render it** (everything that goes through the app's Markdown view). Chat lines use `/say-<language>`, which already does the same job.
