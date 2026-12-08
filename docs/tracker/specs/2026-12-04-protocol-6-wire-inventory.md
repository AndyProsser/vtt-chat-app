# Protocol 6: the wire inventory (frozen 2026-12-04; to be built in 0.8.0)

This is the **contract freeze** for 0.8.0 ([ROADMAP Stage 16](../../../ROADMAP.md#stage-16-campaign-memory-protocol-6-080)),
written from the approved design, [campaign memory and Recall](2026-12-04-0.8.0-campaign-memory-design.md), and its
spike results. The rule is Stage 15's (Andy, 2026-12-02): every wire change for protocol 6 is decided and written here
**before 0.8.0 is built**, and goes into the one bump; a field that turns up later waits for protocol 7. A "wire change"
is any new or changed field, route or message between server and apps
([VERSIONING-AND-DEPLOYMENT.md](../../architecture/VERSIONING-AND-DEPLOYMENT.md)): `PROTOCOL_VERSION` 5 → 6, the
version to 0.8.0, a 0.7 app cannot join a 0.8 server, and the guard (`backend/src/lib/wire/contract.ts` against
`shared/protocol.contract.json`) is updated from these rows at the start of 0.8.0, not before.

**Built in 0.8.0 (2026-12-05):** the server side of all six rows and Recall's desktop panel; rows 4 and 5 serve fields their 0.8.2 and 0.8.3 behaviour will fill. **Status: frozen 2026-12-04 (Andy).** All six rows went through with Andy, his answers are in each row, and the release split below is agreed. Calls marked **my call** are Claude's, for Andy to
veto; **Open** is for Andy to answer.

```mermaid
flowchart LR
  I[This inventory] --> F{Andy freezes a row}
  F --> C[contract.ts + shared types]
  C --> S["0.8.0: server stores and serves every row<br/>+ Recall end to end"]
  S --> M["0.8.2: memory grows<br/>(cards, relations, threads, glossary)"]
  S --> L["0.8.3: lore import"]
```

## The rows

### 1. ✅ Recall search (DM only)

**Wire:** `GET /api/campaigns/:id/recall?q=<text>&sessions=<last3|last10|all|recordingId>` → `RecallResult`:

```ts
interface RecallResult {
  state: 'ready' | 'learning'; // learning: indexing or re-embedding; results are full-text only meanwhile
  entries: RecallEntry[]; // at most 3: memory cards
  passages: RecallPassage[]; // at most 10
}
interface RecallEntry {
  id: string; // a glossary entry id (row 4)
  kind: GlossaryKind; // row 4's widened list
  name: string;
  gist: string;
  sessions: { recordingId: string; number: number }[]; // where it was seen, newest first, at most 5
}
interface RecallPassage {
  id: string;
  source: 'transcript' | 'notes' | 'dm-summary' | 'dm-notes' | 'handout' | 'lore' | 'chat';
  label: string; // "Session 12 · 1:14:02", "DM Notes · Places", a handout's title
  recordingId: string | null; // transcript, notes, dm-summary, and chat during a recording
  atMs: number | null; // offset in the recording (transcript only)
  ref: string | null; // handout id, lore import id, DM Notes heading, first chat message id
  snippet: string; // matched words wrapped in <mark>…</mark>, as History search's snippets already are
}
```

Refused (`403`) for anyone but the campaign's DM, and (`409 recall_off`) when the operator has Recall off. `q` of
fewer than three characters returns empty lists.

**Added after the freeze (2026-12-08, for 0.8.1):** `RecallPassage` gains two optional response fields, `mediaId` and
`page`, naming the PDF and page a passage was read from, so a result can open it there. Additive and ignored by an app
or server that does not know them, so `PROTOCOL_VERSION` stays 6 and 0.8.x still mixes. The DM Notes file list gains
the same additive `mediaId`, so the app can find the attachment a passage names.

**My calls:** one route for cards and passages (one round trip while typing); `sessions` is the only filter in 0.8.0;
the snippet uses History search's `<mark>` convention (`ts_headline` there), so both apps reuse one
renderer; vector-only hits, which have no matched words, come back as the passage's opening words.

**Open:** none.

### 2. ✅ A Recall result in context, and the recall mark

**Wire:**

- `GET /api/campaigns/:id/recall/passages/:passageId` → `{ passage: RecallPassage, before: string[], after: string[] }`
  — the surrounding text (a transcript minute either side, the rest of the note section or handout). **No side
  effects.**
- `POST /api/campaigns/:id/recall/marks` `{ passageId } | { entryId }` → `204`. Records that the DM opened it; the
  next processing job promotes it (design: "Recalled facts become memory"). Idempotent per DM, item and day.

**My call:** the mark is its own `POST`, not a side effect of the `GET`, so a prefetch or a retry never marks
anything. The app sends it when the DM opens a result.

**Open:** none.

### 3. ✅ Recall's state on the campaign snapshot (DM only)

**Wire:** an additive `recall: 'off' | 'learning' | 'ready'` on the campaign snapshot, sent **to the DM only**. `off`
hides the tray item, panel and hotkey; `learning` shows the panel with a quiet "still learning" note (first index,
backfill, re-embed). A `recall.state` event pushes changes to the DM's open connections. An older server omits it,
which the 0.8 app treats as `off` (it cannot happen across the bump, but costs nothing).

**Not new:** the off-site notice. The existing `processing: 'local' | 'offsite'` on the snapshot is computed from the
AI settings; **my call:** that computation also counts the embedding backend, so a cloud embedding provider shows the
same notice. No field changes.

**Open:** none.

### 4. ✅ Glossary entries become memory entries

The glossary routes (`/api/campaigns/:id/glossary`, DM only) stay; the entry they return grows. Today:
`{ id, term, kind: 'person'|'place'|'item'|'spell'|'other', aliases, status: 'approved'|'suggested' }`.

**Wire:**

- `kind` widens to `person | creature | place | group | item | quest | thread | spell | other` (design: the union of
  the glossary's and memory's lists, in the glossary's words).
- New fields: `gist` (one line, may be empty), `source` (`dm | session | recall | import-text | import-audio`),
  `visibility` (`table | dm`), `resolved` (boolean; meaningful for `quest` and `thread`), `firstSeen` and `lastSeen`
  (`{ recordingId, number } | null`), `timesSeen`, `timesRecalled`.
- `relations`: `{ id, otherId, otherName, fact, lastSeen: { recordingId, number } | null }[]` (one-line facts, design
  approach A), read with the entry.
- `pendingGist`: `{ text, recordingId } | null` — the AI's suggested new gist for an entry **the DM wrote** (the AI
  never overwrites it, design rule); and `POST …/glossary/:termId/pending` `{ accept: boolean }` to take or drop it.
- `PATCH …/glossary/:termId` accepts `gist`, `visibility` and `resolved` besides today's fields; any DM edit makes
  `source` stay as it was but marks the entry DM-owned (server side, not a field).
- `DELETE …/glossary/:termId/relations/:relationId` lets the DM remove a wrong relation.
- `status: 'suggested'` keeps its meaning (a term waiting for the DM, for Whisper); **memory now fills it** (design:
  glossary suggestions from memory). No new value.

**My calls:** relations are read and deletable but **not written by the DM in 0.8** (a relation the DM wants is a gist
line); the list route returns everything (a campaign is a few hundred entries; `GLOSSARY_TERMS_MAX` is 2000) with
client-side filters by kind and source; `/npc`'s picker is this list filtered to `person`, so `/npc` needs no row.

**Open:**

- **A. Decided (Andy, 2026-12-04):** no hand-added relations in 0.8; editing the gist is enough until real use says
  otherwise.
- **B. Decided (Andy, 2026-12-04; confirmed 2026-12-05):** yes, a quiet "suggested update" with Accept / Dismiss on the
  DM's own entry; never an overwrite. **The DM's words are never changed.** Entries the AI learned update automatically
  when it is confident, and `pendingGist` is used for them only when it is unsure (the design's key rule 1). It is
  passive: no notification, nothing during play, nothing breaks if it is never answered.
- **Also decided 2026-12-05 (no wire change):** `status: 'suggested'` is used only for an **unsure** name; confident
  names go straight to Whisper's vocabulary.

### 5. ✅ Lore import

Step H's pipeline (design: "The rest of Stage 16"; tracker notes for Step H). DM only.

**Wire:**

- `POST /api/campaigns/:id/lore` — JSON `{ text, title? }` or multipart `{ audio, title? }` (the desktop recorder and
  a phone's voice memo both upload a file) → `{ importId }`.
- `GET /api/campaigns/:id/lore` → the campaign's imports: `{ id, title, kind: 'text'|'audio', status, createdAt,
appliedAt }[]`, `status` one of `queued | transcribing | extracting | ready | failed | applied`.
- `GET /api/campaigns/:id/lore/:importId/proposals` → `{ tempId, kind, name, aliases, gist, relations: { otherName,
fact }[], action: 'new' | 'merge', mergeIntoId: string | null, excerpt }[]` (only when `ready`).
- `POST /api/campaigns/:id/lore/:importId/apply` `{ keep: string[], tableKnows: string[] }` → `204`; nothing is saved
  before this (Step H rule). Applied lore also becomes Recall passages (`dm` unless marked).
- `DELETE /api/campaigns/:id/lore/:importId` — drops an unapplied import (and its audio, if still held).
- A `lore.state` event `{ campaignId, importId, status }` to the DM's connections, so the app need not poll.

**My calls:** the desktop narration recorder is app-only (it records to a file and uses the same upload), so it needs no
row; the phone web app can upload a file with the same route whenever it gets a lore screen.

**Open:**

- **C. Decided (Andy, 2026-12-04):** lore import is 0.8.2, after Recall and the memory graph (0.8.3 since 2026-12-08, below).
- **Decided 2026-12-05 (Andy, key rule 1; no wire change):** confident proposals are applied as soon as extraction
  finishes; `proposals` lists **only the unsure ones**, and `apply` ticks among those. An import whose proposals are
  never looked at keeps its confident entries and loses nothing. This replaces Step H's "nothing is saved before the DM
  approves".

### 6. ✅ Nothing else on the chat, roster or records routes

Checked against the design: Recall marks, passage indexing, the ranked package, the worker's yielding while the Recall
panel is open, and glossary suggestions for Whisper are **server-only**. The transcript reaches the DM through row 1's
passages; the transcript route's rules are unchanged. `/npc` uses row 4. This row exists so the freeze records that
these were checked, not forgotten.

**My call (one exception to check):** "yield while the DM has Recall open" needs the server to know the panel is open.
**Proposal:** no new frame — a Recall query (row 1) counts as "open" for two minutes after the last one. Server-only.

**Added in 0.8.1 without a new protocol number** (Andy, 2026-12-08: 0.8 had only just started and nobody was using
it): `table.hangup` both ways, and the server's `table.rules` and `recording.auto`
([the design](2026-12-08-0.8.1-end-of-session-design.md)). An 0.8.0 app ignores them; an 0.8.0 server answers
`table.hangup` with an error.

## What is not wire

- **The operator's settings** (`recall.enabled`, the embedding backend for indexing, the model and dimensions) live in
  `AiSettings`, set by `vtt-admin`; apps only see row 3's state.
- **Progress-watching for a local LLM call** (stream the tokens so a slow call is extended and only a silent one is
  stuck): worker-internal, from the Stage 15 patch list; built with the memory calls in 0.8.2.
- **The Postgres image with pgvector, the migrations, the backfill**, the Recall hotkey and panel, and the desktop
  recorder.
- **The campaign archive** ([CAMPAIGN-EXPORT.md](../../architecture/CAMPAIGN-EXPORT.md)): not wire, but its format
  carries the merged glossary/memory entries, relations and lore imports, so its `manifest.json` version goes up in
  0.8.0. Passages and embeddings are **not** exported; an import re-indexes them.

## The releases (agreed with Andy, 2026-12-04)

| Release   | Name                     | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0.8.0** | The contract, and Recall | Protocol 6 frozen and guarded; the server stores and serves **every row**. The `vtt-chat-postgres` image (pgvector), the migrations (passages, recall marks, the glossary/memory merge, lore tables), the backfill of existing campaigns. Indexing (bulk on local or remote, live writes in the backend). **Recall end to end in the desktop app** (rows 1–3): panel, hotkey, results, context, marks; today's memory entries already show as cards. Operator settings and `vtt-admin`. |
| **0.8.2** | Memory grows             | No wire. The memory call writes relations and threads; recall marks are promoted; entries' visibility follows their evidence; the ranked package replaces `relevantMemory`; glossary suggestions from memory; the glossary screen shows gist, kind, relations, pending gists (row 4's UI); `/npc` picks from people met; progress-watching for local LLM calls.                                                                                                                         |
| **0.8.3** | Lore import              | No wire. Text and structured-notes import, audio upload, the desktop narration recorder, the preview-and-tick screen (row 5's UI).                                                                                                                                                                                                                                                                                                                                                      |
| **0.8.x** | Patches                  | Tuning (the rare-word threshold at scale, chunk sizes), Recall in the phone web app if wanted (row 1 already serves it), anything found in use that needs no field.                                                                                                                                                                                                                                                                                                                     |

**Why this order (my call):** Recall is the headline and needs only rows 1–3 working, so it ships first and starts
collecting recall marks; the memory graph improves Recall's cards and the AI's cost without changing what the DM does;
lore import is the most self-contained and the least needed mid-session. Each later release only fills in behaviour
behind fields 0.8.0 already serves, which is what lets the later releases be patches.

**Renumbered 2026-12-08 (Andy):** 0.8.1 shipped what was built (end of session, Recall opens its source), so memory grows
is 0.8.2 and lore import 0.8.3.
